import { config } from '../../environment/config.ts';
import { kill, sql, start, stop } from '../../environment/deployment.ts';
import { waitFor } from '../../support/process.ts';
import { reconcile } from '../../support/reconciliation.ts';
import { expect, issues, pause, test } from '../../support/integration.ts';

test.describe('Recovery', () => {
  test('REC-01 after an outage, every failed event is found with SQL and recovered by a replay', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await receiver.offline();
    for (let i = 1; i <= 5; i++) {
      const { number } = await on.create({ title: `Reported during the outage ${i}` });
      await on.comment(number, `Details ${i}`);
      await on.close(number);
    }
    await hook.settled();
    await receiver.online();
    expect(await hook.discrepancies()).toHaveLength(15);

    const began = Date.now();
    for (const { uuid } of await hook.status()) await replay(hook, uuid); // oldest first
    await hook.waitFor(15, 60);
    const seconds = (Date.now() - began) / 1000;
    test.info().annotations.push({ type: 'measured', description: `15 events replayed in ${seconds.toFixed(1)} s` });
    console.log(`15 events replayed in ${seconds.toFixed(1)} s`);
    await waitFor('every failure is recovered', async () => (await hook.status()).every((row) => row.outcome === 'failed' && row.recovered));
    expect(await hook.discrepancies()).toEqual([]);
  });

  test('REC-02 a replay has the same content and a new delivery ID', { tag: '@INT-006' }, async ({ as, newHook, replay, repo }) => {
    const hook = await newHook({ secret: 'synthetic-secret' });
    await issues(as.alice, repo).create();
    const [original] = await hook.waitFor(1);
    await hook.settled();
    await replay(hook, original.uuid);
    const [, copy] = await hook.waitFor(2);
    expect(copy.raw.equals(original.raw)).toBe(true);
    expect(copy.uuid).not.toBe(original.uuid);
    // No header tells that this is a replay. Only the content is a key to find a duplicate.
    const names = (d: typeof copy) => Object.keys(d.headers).sort();
    expect(names(copy)).toEqual(names(original));
    const changed = names(copy).filter((name) => copy.headers[name] !== original.headers[name]);
    expect(changed).toEqual(['x-gitea-delivery', 'x-github-delivery', 'x-gogs-delivery']);
    await hook.settled();
    expect(await reconcile('05-repeated-events', hook.id)).toMatchObject([{ action: 'opened', records: 2, successful: 2, delivery_ids: 2 }]);
  });

  test('REC-03 a receiver that answers too late has the event twice after the replay', { tag: ['@INT-004', '@INT-006'] }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    // The receiver processes the event, but its answer comes after the time limit.
    receiver.answer(hook.path, { delayMs: 7000, processed: true });
    await issues(as.alice, repo).create();
    const [open] = await hook.settled();
    expect(open).toMatchObject({ outcome: 'failed', status: 0 });
    receiver.answer(hook.path);
    await replay(hook, open.uuid); // correct from the view of Gitea
    await hook.waitFor(2);
    await waitFor('the replay is recorded', async () => (await hook.status())[0].recovered);
    expect((await hook.discrepancies()).map((row) => `${row.discrepancy}: ${row.detail}`)).toEqual(['repeated: 2 times with 2 delivery IDs']);
  });

  test('REC-04 replaying an old event last leaves the wrong status downstream', { tag: ['@INT-005', '@INT-006'] }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    receiver.answer(hook.path, { status: 503 });
    await on.close(number);
    await hook.waitFor(2);
    const [open] = await hook.settled();
    receiver.answer(hook.path);
    await on.reopen(number);
    await hook.waitFor(3);
    await replay(hook, open.uuid);
    await hook.waitFor(4);
    await waitFor('the replay is recorded', async () => (await hook.status())[0].recovered);
    expect((await as.alice.ok('GET', `/repos/${repo}/issues/${number}`)).state).toBe('open');
    expect(hook.received.at(-1)!.payload.issue.state).toBe('closed');
    expect((await hook.discrepancies()).map((row) => `${row.discrepancy}: ${row.detail}`)).toContain('wrong final status: received closed, record open');
  });

  test('REC-05 a crash of Gitea interrupts one delivery and the waiting ones are sent later', { tag: ['@INT-004', '@INT-005'] }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    receiver.answer(hook.path, { delayMs: 4500, processed: false });
    await on.close(number);
    await on.comment(number, 'Waiting in the queue');
    await hook.waitFor(2); // the delivery of "closed" has begun
    await kill(config.targetVersion);
    receiver.answer(hook.path);
    await start(config.targetVersion);
    await hook.waitFor(3);
    await waitFor('nothing is waiting', async () => (await hook.status()).every((row) => row.outcome !== 'waiting'));
    await pause(10);
    expect(hook.log).toEqual(['issues opened', 'issues closed', 'issue_comment created']);
    // The interrupted delivery is not repeated. It can be found and replayed like a failed one.
    const open = await hook.status();
    expect(open).toEqual([expect.objectContaining({ action: 'closed', outcome: 'interrupted', recovered: false })]);
    await replay(hook, open[0].uuid);
    await hook.waitFor(4);
    await waitFor('the replay is recorded', async () => (await hook.status())[0].recovered);
  });

  test('REC-06 events that wait during a normal restart of Gitea are sent afterwards', { tag: '@INT-004' }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    receiver.answer(hook.path, { delayMs: 2000 });
    const { number } = await on.create();
    await on.comment(number, 'One');
    await on.comment(number, 'Two');
    await on.close(number);
    await hook.waitFor(1);
    await stop(config.targetVersion);
    receiver.answer(hook.path);
    await start(config.targetVersion);
    await hook.waitFor(4);
    await waitFor('nothing is waiting', async () => (await hook.status()).every((row) => row.outcome !== 'waiting'));
    // Nothing is missing or repeated. The order can change, also with a single worker: "closed" was
    // sometimes sent before the older comments. It does not happen every time, so it is only recorded.
    const differences = await hook.discrepancies();
    expect(differences.filter((row) => !['out of order', 'wrong final status'].includes(row.discrepancy))).toEqual([]);
    const measured = `order after the restart: ${hook.received.map((d) => d.payload.comment?.body ?? d.payload.action).join(', ')}`;
    test.info().annotations.push({ type: 'measured', description: measured });
    console.log(measured);
    // The delivery that was running has no result (RISK-02). Nothing else is open.
    expect((await hook.status()).filter((row) => row.action !== 'opened')).toEqual([]);
  });

  test('REC-07 events of a deactivated webhook are not recorded and cannot be recovered', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    const settings = { events: ['issues'] }; // repeated because of BUG-016
    await as.alice.ok('PATCH', `/repos/${repo}/hooks/${hook.id}`, { ...settings, active: false });
    await on.close(number);
    await as.alice.ok('PATCH', `/repos/${repo}/hooks/${hook.id}`, { ...settings, active: true });
    await on.comment(number, 'The webhook is active again');
    await hook.waitFor(2);
    expect(hook.log).toEqual(['issues opened', 'issue_comment created']);
    expect(await hook.settled()).toEqual([]); // the delivery history looks perfect
    const gaps = (await reconcile('02-activity-vs-events', hook.id)).filter((row) => row.missing !== 0);
    expect(gaps).toMatchObject([{ activity: 'closed', records: 1, events: 0, missing: 1 }]);
  });

  test('REC-08 the clean-up deletes failed events that nobody has replayed', { tag: '@INT-005' }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    receiver.answer(hook.path, { status: 500 });
    await issues(as.alice, repo).create();
    await waitFor('the failure', async () => (await hook.status())[0]?.outcome === 'failed');
    const cleanUp = async () => {
      await as.root.ok('POST', '/admin/cron/cleanup_hook_task_table');
      await pause(3);
      return (await hook.status()).length;
    };
    expect(await cleanUp(), 'records after the clean-up on the same day').toBe(1);
    // Makes this one record eight days old.
    await sql(`update hook_task set delivered = delivered - 8 * 86400 * 1000000000::bigint where hook_id = ${hook.id}`);
    expect(await cleanUp(), 'records after the clean-up eight days later').toBe(0);
    expect((await reconcile('02-activity-vs-events', hook.id))).toMatchObject([{ activity: 'opened', records: 1, events: 0, missing: 1 }]);
  });

  // Two limits of the delivery, recorded as integration risks. The tests notice when Gitea changes them.
  test('REC-09 the web page lists only the newest ten deliveries, SQL finds all', { tag: '@INT-005' }, async ({ as, newHook, pageAs, receiver, repo }) => {
    const hook = await newHook();
    receiver.answer(hook.path, { status: 503 });
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    for (let i = 1; i < 12; i++) await on.comment(number, `Comment ${i}`);
    const failed = await waitFor('twelve failures', async () => {
      const rows = await hook.status();
      return rows.length === 12 && rows.every((row) => row.outcome === 'failed') && rows;
    });
    const newest = failed.map((row) => row.uuid).slice(-10).sort();
    for (const path of [hook.page, `${hook.page}?page=2`]) {
      const page = await pageAs('alice', path);
      const shown = (await page.locator('button.show-panel').allTextContents()).map((text) => text.trim());
      expect(shown.sort(), path).toEqual(newest);
    }
    expect((await as.alice.get(`/repos/${repo}/hooks/${hook.id}/deliveries`)).status, 'delivery history in the API').toBe(404);
  });

  test('REC-10 a delivery that runs during a normal restart is not repeated, but can be found and replayed', { tag: ['@INT-004', '@INT-005'] }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    receiver.answer(hook.path, { delayMs: 2000 }); // far below the time limit of five seconds
    await issues(as.alice, repo).create();
    await hook.waitFor(1);
    await stop(config.targetVersion);
    receiver.answer(hook.path);
    await start(config.targetVersion);
    await pause(10);
    expect(hook.received).toHaveLength(1);
    const open = await hook.status();
    expect(open).toMatchObject([{ action: 'opened', outcome: 'interrupted', recovered: false }]);
    await replay(hook, open[0].uuid);
    await waitFor('the replay is recorded', async () => (await hook.status())[0].recovered);
  });
});
