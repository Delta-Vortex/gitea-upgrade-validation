import type { Api } from '../../support/api.ts';
import { READER, readOnly, reconcile } from '../../support/reconciliation.ts';
import { waitFor } from '../../support/process.ts';
import { expect, issues, pause, test, type Hook } from '../../support/integration.ts';

/** Switches the webhook on or off. Names the events because of BUG-016. */
const activate = (api: Api, hook: Hook, active: boolean) => api.ok('PATCH', `/repos/${hook.repo}/hooks/${hook.id}`, { events: ['issues'], active });
const gaps = async (hook: Hook, from = 0) => (await reconcile('02-activity-vs-events', hook.id, [], [], from)).filter((row) => row.missing !== 0 || row.unclear !== 0);
const now = () => Math.floor(Date.now() / 1000);

test.describe('Reconciliation', () => {
  test('SQL-01 a mixed workload has no unexplained difference', { tag: ['@INT-003', '@INT-009'] }, async ({ as, newHook, repo, webhookWorkers }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
    const numbers: number[] = [];
    for (let i = 0; i < 6; i++) numbers.push((await on.create({ title: `Workload ${i}` })).number);
    // Two people work on different issues at the same time.
    await Promise.all(numbers.map(async (number, i) => {
      const by = issues(i % 2 ? as.bob : as.alice, repo);
      const comment = await by.comment(number, `Comment on ${number}`);
      await by.close(number);
      await by.edit(number, { title: `Workload ${i}, new title` });
      if (i % 3 === 0) await by.reopen(number);
      await by.editComment(comment.id, `Edited comment on ${number}`);
      await by.comment(number, `Second comment on ${number}`);
    }));
    await hook.waitFor(6 + 5 * 6 + 2);
    expect(await hook.settled()).toEqual([]);

    const activity = await reconcile('02-activity-vs-events', hook.id);
    const total = (name: string) => activity.filter((row) => row.activity === name).reduce((sum, row) => sum + row.records, 0);
    // The numbers are known from the workload, so an empty result cannot be mistaken for success.
    expect(Object.fromEntries(['opened', 'comment created', 'comment edited', 'closed', 'reopened', 'title or text edited'].map((n) => [n, total(n)])))
      .toEqual({ opened: 6, 'comment created': 12, 'comment edited': 6, closed: 6, reopened: 2, 'title or text edited': 6 });
    expect(activity.filter((row) => row.missing !== 0)).toEqual([]);
    expect(activity.filter((row) => row.unclear !== 0 && row.records < 2), 'a single activity is never unclear').toEqual([]);
    expect(await reconcile('01-payload-vs-records', hook.id)).toEqual([]);
    expect(await reconcile('05-repeated-events', hook.id)).toEqual([]);
    const differences = await hook.discrepancies();
    if (webhookWorkers === 1) expect(differences).toEqual([]);
    // With several workers, only the order is allowed to differ, and what follows from it.
    else expect(differences.filter((row) => !['out of order', 'wrong final status'].includes(row.discrepancy))).toEqual([]);
  });

  test('SQL-02 the queries find every kind of discrepancy', { tag: '@INT-009' }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    await on.close(number);
    await hook.waitFor(2);
    await on.comment(number, 'Hello');
    await hook.waitFor(3);
    await hook.settled();
    const [opened, closed, comment] = hook.received;
    const kinds = async (journal: typeof hook.received) => (await reconcile('07-received-vs-records', hook.id, journal)).map((row) => row.discrepancy);
    const at = (delivery: typeof opened, position: number, changes = {}) => ({ ...delivery, position, ...changes });

    expect(await kinds([opened, closed, comment])).toEqual([]);
    expect(await kinds([opened, comment])).toEqual(['missing']);
    expect(await kinds([opened, closed, comment, at(comment, 1004)])).toEqual(['repeated']);
    expect(await kinds([opened, closed, at(comment, 1003, { text: comment.text.replace('Hello', 'Hullo') })])).toEqual(['altered']);
    expect(await kinds([opened, closed, comment, at(comment, 1, { uuid: 'unknown', text: '{"other": true}' })])).toEqual(['unknown']);
    expect(await kinds([at(closed, 1), at(comment, 2), at(opened, 3)])).toEqual(['out of order', 'wrong final status']);
    expect(await kinds([])).toEqual(['missing', 'missing', 'missing']);
  });

  test('SQL-03 the user of the queries can only read, and not the secrets', { tag: '@INT-003' }, async ({ newHook }) => {
    const hook = await newHook({ secret: 'synthetic-secret' });
    expect(await readOnly('select current_user')).toBe(READER);
    await expect(readOnly('update issue set is_closed = true')).rejects.toThrow(/read-only transaction|permission denied/);
    // Also not when the default of the user is switched off.
    await expect(readOnly('set default_transaction_read_only = off; delete from hook_task')).rejects.toThrow(/permission denied/);
    await expect(readOnly(`select secret from webhook where id = ${hook.id}`)).rejects.toThrow(/permission denied/);
  });

  test('SQL-04 activity on issues that are older than the webhook is checked', { tag: ['@INT-003', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const on = issues(as.alice, repo);
    const comments: number[] = [];
    for (let i = 1; i <= 2; i++) {
      await on.create({ title: `Older issue ${i}` });
      comments.push((await on.comment(i, 'Before the webhook')).id);
      await on.close(i); // must not be reported: nobody was subscribed
      await on.reopen(i);
    }
    await pause(2);
    const hook = await newHook();
    const everything = async (number: number) => {
      await on.comment(number, 'After the webhook');
      await on.editComment(comments[number - 1], 'Edited after the webhook');
      await on.edit(number, { title: `New title ${number}` });
      await on.edit(number, { body: 'New text' });
      await on.edit(number, { assignees: ['alice'] });
      await on.close(number);
    };
    await everything(1);
    await hook.waitFor(6);
    await hook.settled();
    const rows = await reconcile('02-activity-vs-events', hook.id);
    expect(rows.map((row) => [row.activity, row.records, row.events, row.missing, row.unclear])).toEqual([
      ['assignee changed', 1, 1, 0, 0], ['closed', 1, 1, 0, 0], ['comment created', 1, 1, 0, 0],
      ['comment edited', 1, 1, 0, 0], ['title or text edited', 2, 2, 0, 0],
    ]);
    // The same on the other issue, without any event.
    await activate(as.alice, hook, false);
    await everything(2);
    await activate(as.alice, hook, true);
    const missing = await gaps(hook);
    expect(new Set(missing.map((row) => row.issue_id)).size).toBe(1);
    expect(missing.map((row) => [row.activity, row.missing])).toEqual([
      ['assignee changed', 1], ['closed', 1], ['comment created', 1], ['comment edited', 1], ['title or text edited', 2],
    ]);
  });

  test('SQL-05 a replay does not hide a missing event of the same kind', { tag: ['@INT-003', '@INT-006', '@INT-009'] }, async ({ as, newHook, replay, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await on.create();
    await on.close(1);
    await on.comment(1, 'Received');
    await on.reopen(1);
    await hook.waitFor(4);
    await hook.settled();
    expect(await gaps(hook)).toEqual([]);
    await pause(3);
    await activate(as.alice, hook, false);
    await on.close(1);
    await on.comment(1, 'Lost');
    await activate(as.alice, hook, true);
    const expected = [{ activity: 'closed', missing: 1 }, { activity: 'comment created', missing: 1 }];
    expect(await gaps(hook)).toMatchObject(expected);
    // Now there are as many "closed" and "created" events as activities, and later even more.
    for (let round = 1; round <= 2; round++) {
      for (const { uuid } of hook.received.slice(1, 3)) await replay(hook, uuid);
      await hook.waitFor(4 + 2 * round);
      await hook.settled();
      expect(await gaps(hook), `after replay ${round}`).toMatchObject(expected);
    }
    const [closed] = await gaps(hook);
    expect(closed).toMatchObject({ records: 2, events: 3 });
    expect(closed.first_gap).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  });

  test('SQL-06 events before the window do not hide a gap inside it', { tag: ['@INT-003', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await on.create();
    await on.close(1);
    await on.reopen(1);
    await hook.waitFor(3);
    await pause(3);
    const from = now();
    expect(await reconcile('02-activity-vs-events', hook.id, [], [], from), 'nothing has happened yet').toEqual([]);
    await activate(as.alice, hook, false);
    await on.close(1);
    await activate(as.alice, hook, true);
    await on.comment(1, 'Received');
    await hook.waitFor(4);
    await hook.settled();
    expect((await reconcile('02-activity-vs-events', hook.id, [], [], from)).map((row) => [row.activity, row.records, row.events, row.missing])).toEqual([
      ['closed', 1, 0, 1], ['comment created', 1, 1, 0],
    ]);
  });

  test('SQL-07 identical events of the same second are reported as unclear, not as complete', { tag: ['@INT-006', '@INT-007', '@INT-009'] }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await on.create();
    await hook.waitFor(1);
    receiver.answer(hook.path, { status: 503 });
    // Close and reopen until two "closed" events are identical. Needs two of them in the same second.
    const twins = await waitFor('two identical events', async () => {
      await on.close(1);
      await on.reopen(1);
      await on.close(1);
      await on.reopen(1);
      return (await reconcile('05-repeated-events', hook.id)).find((row) => row.action === 'closed' && row.records === 2);
    }, 30);
    const failed = await waitFor('all have failed', async () => {
      const rows = await hook.status();
      return rows.every((row) => row.outcome === 'failed') && rows;
    });
    receiver.answer(hook.path);
    const { uuid } = failed.find((row) => row.task === twins.first_task);
    const before = hook.received.length;
    await replay(hook, uuid); // only one of the two
    await hook.waitFor(before + 1);
    await waitFor('the replay is recorded', async () => (await hook.status()).find((row) => row.uuid === uuid).recovered);
    const pair = (await hook.status()).filter((row) => [twins.first_task, twins.last_task].includes(row.task));
    expect(pair.map((row) => [row.recovered, row.unclear]), '04').toEqual([[true, true], [true, true]]);
    expect((await hook.discrepancies()).filter((row) => row.discrepancy === 'unclear'), '07').toMatchObject([{ task: twins.first_task, detail: '2 failed, 1 received later' }]);
    expect((await gaps(hook)).some((row) => row.activity === 'closed' && row.unclear > 0), '02').toBe(true);
  });
});
