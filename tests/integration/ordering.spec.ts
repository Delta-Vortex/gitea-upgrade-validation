import { config } from '../../environment/config.ts';
import { PASSWORD } from '../../seed/accounts.ts';
import { reconcile } from '../../support/reconciliation.ts';
import { expect, issues, test } from '../../support/integration.ts';
import { WebSession } from '../../support/web-session.ts';

/** Limit of Integration Engineering for normal operation in this environment. */
const LIMIT_SECONDS = 10;

test.describe('Order and rapid updates', () => {
  test('ORD-01 the installation runs with the intended number of workers', { tag: '@INT-006' }, async ({ webhookWorkers }) => {
    const session = await WebSession.login('root', PASSWORD);
    const queues = await (await session.get('/-/admin/monitor/queue')).text();
    const row = queues.split('<tr>').find((part) => part.includes('webhook_sender'))!;
    const detail = await (await session.get(/href="([^"]+)"/.exec(row)![1])).text();
    expect(/name="max-number"[^>]*placeholder="Currently (\d+)"/.exec(detail)?.[1]).toBe(String(webhookWorkers));
  });

  test('ORD-02 a slow delivery is overtaken only if there are several workers', { tag: ['@INT-006', '@INT-007'] }, async ({ as, newHook, receiver, repo, webhookWorkers }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    // The receiver needs three seconds for "closed" and processes it at the end.
    const processed: string[] = [];
    receiver.answer(hook.path, ({ payload }) => {
      const delayMs = payload.action === 'closed' ? 3000 : 0;
      setTimeout(() => processed.push(payload.action), delayMs);
      return { delayMs };
    });
    await on.close(number);
    await hook.waitFor(2);
    await on.reopen(number);
    await hook.waitFor(3);
    await expect.poll(() => processed.length, { timeout: 15_000 }).toBe(2);
    await hook.settled();
    const overtaken = await reconcile('06-delivery-order', hook.id);
    expect((await as.alice.ok('GET', `/repos/${repo}/issues/${number}`)).state).toBe('open');
    if (webhookWorkers === 1) {
      expect(processed).toEqual(['closed', 'reopened']);
      expect(overtaken).toEqual([]);
    } else {
      // The issue is open, but "closed" is the last thing that the receiver has processed.
      expect(processed).toEqual(['reopened', 'closed']);
      expect(overtaken).toMatchObject([{ action: 'reopened', state: 'open' }]);
    }
  });

  test('ORD-03 rapid status changes arrive completely, once and in time', { tag: ['@INT-006', '@INT-007'] }, async ({ as, newHook, repo, webhookWorkers }) => {
    const CHANGES = 40;
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    const sent = [Date.now()];
    for (let i = 1; i <= CHANGES; i++) {
      await (i % 2 ? on.close(number) : on.reopen(number));
      sent.push(Date.now());
    }
    await hook.waitFor(CHANGES + 1);
    expect(await hook.settled()).toEqual([]);
    expect(hook.received).toHaveLength(CHANGES + 1);
    expect(new Set(hook.received.map((d) => d.uuid)).size).toBe(CHANGES + 1);
    expect((await reconcile('02-activity-vs-events', hook.id)).map((r) => [r.activity, r.records, r.events])).toEqual([
      ['closed', CHANGES / 2, CHANGES / 2], ['opened', 1, 1], ['reopened', CHANGES / 2, CHANGES / 2],
    ]);
    // "sent" is the time after the answer of the API, so a delay can be slightly too small, not too big by much.
    const slowest = Math.max(...hook.received.map((d) => d.arrivedAt)) - sent[0];
    const longest = Math.max(...[...hook.received].map((d, i) => d.arrivedAt - sent[Math.min(i, CHANGES)])) / 1000;
    const moments = new Set(hook.received.map((d) => d.payload.issue.updated_at)).size;
    const contents = new Set(hook.received.map((d) => d.text)).size;
    const order = (await hook.discrepancies()).filter((row) => row.discrepancy === 'out of order').length;
    const measured = `${webhookWorkers} worker(s): ${CHANGES + 1} events in ${(slowest / 1000).toFixed(1)} s, longest delay ${longest.toFixed(1)} s, `
      + `${moments} different updated_at, ${contents} different contents, ${order} out of order`;
    test.info().annotations.push({ type: 'measured', description: measured });
    console.log(measured);
    expect(longest).toBeLessThan(LIMIT_SECONDS);
    // updated_at has seconds only. It cannot sort rapid changes, and different events have the same content.
    expect(moments).toBeLessThan(CHANGES);
    if (webhookWorkers === 1) expect(order).toBe(0);
  });

  test('ORD-04 simultaneous changes: one event for every change in the database', { tag: ['@INT-007', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    const answers = await Promise.all(Array.from({ length: 12 }, (_, i) =>
      as.alice.send('PATCH', `/repos/${repo}/issues/${number}`, { state: i % 2 ? 'open' : 'closed' })));
    const comments = await Promise.all(Array.from({ length: 12 }, (_, i) => on.comment(number, `Simultaneous ${i}`)));
    await hook.waitFor(comments.length + 2);
    expect(await hook.settled()).toEqual([]);
    const refused = answers.filter((a) => a.status !== 201).length;
    console.log(`${config.targetVersion}: ${refused} of ${answers.length} simultaneous status changes refused with ${[...new Set(answers.map((a) => a.status))].join(', ')}`);
    expect((await reconcile('02-activity-vs-events', hook.id)).filter((row) => row.missing !== 0)).toEqual([]);
    expect((await hook.discrepancies()).filter((row) => ['missing', 'altered', 'unknown'].includes(row.discrepancy))).toEqual([]);
  });

  test('ORD-05 normal operation: events arrive within ten seconds', { tag: ['@INT-004', '@INT-007'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const delays: number[] = [];
    for (let i = 1; i <= 10; i++) {
      const before = Date.now();
      await on.create({ title: `Normal operation ${i}` });
      await hook.waitFor(i);
      delays.push((hook.received[i - 1].arrivedAt - before) / 1000);
    }
    const measured = `delay from the request to the arrival: ${Math.min(...delays).toFixed(1)} to ${Math.max(...delays).toFixed(1)} s`;
    test.info().annotations.push({ type: 'measured', description: measured });
    console.log(measured);
    expect(Math.max(...delays)).toBeLessThan(LIMIT_SECONDS);
  });
});
