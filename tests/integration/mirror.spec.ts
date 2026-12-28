import { sql } from '../../environment/deployment.ts';
import { PASSWORD } from '../../seed/accounts.ts';
import { Api } from '../../support/api.ts';
import { IssueMirror } from '../../support/issue-mirror.ts';
import { waitFor } from '../../support/process.ts';
import { reconcile } from '../../support/reconciliation.ts';
import { expect, issues, pause, test, type Hook } from '../../support/integration.ts';

const HOUR = 3600;
/** Makes the recorded deliveries older. The issues are not changed. */
const age = (hook: Hook, hours: number) => sql(`update hook_task set delivered = delivered - ${hours * HOUR} * 1000000000::bigint where hook_id = ${hook.id}`);
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000);

// The API as the source of the current status (decision of Integration Engineering). These tests check
// that the recommendation for the downstream service works. The result is always compared with SQL.
test.describe('Reconciliation through the API', () => {
  test('API-01 a changed due date has no event, but a read of the changes finds it', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const mirror = new IssueMirror(as.alice, repo);
    const { number } = await on.create();
    await on.create({ title: 'Not changed' });
    await hook.waitFor(2);
    await mirror.readAll();
    expect(await mirror.differences(hook.id)).toEqual([]);

    const steps: [string, object][] = [
      ['added', { due_date: '2027-01-15T00:00:00Z' }], ['changed', { due_date: '2027-02-20T00:00:00Z' }], ['removed', { unset_due_date: true }],
    ];
    for (const [step, fields] of steps) {
      await pause(2); // the API filters by whole seconds
      const before = secondsAgo(0);
      await on.edit(number, fields);
      expect(await mirror.differences(hook.id), `${step}, before the read`).toMatchObject([{ issue: number, field: 'due date' }]);
      expect(await mirror.readChanges(new Date(Math.floor(before.getTime() / 1000) * 1000)), `${step}: issues that were read`).toEqual([number]);
      expect(await mirror.differences(hook.id), `${step}, after the read`).toEqual([]);
    }
    expect(hook.received).toHaveLength(2); // still only the two opened events
  });

  test('API-02 every later event of the issue contains the current due date', { tag: ['@INT-002', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await on.edit(number, { due_date: '2027-01-15T00:00:00Z' });
    await on.comment(number, 'Any other activity');
    const [, comment] = await hook.waitFor(2);
    const { due_date } = await as.alice.ok('GET', `/repos/${repo}/issues/${number}`);
    expect(comment.payload.issue.due_date).toBe(due_date);
    expect(due_date).toContain('2027-01-15');
  });

  test('API-03 a read of the changes finds everything except a deleted issue', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const mirror = new IssueMirror(as.alice, repo);
    for (const title of ['Same', 'Closed', 'Renamed', 'Commented', 'Deleted']) await on.create({ title });
    await mirror.readAll();
    await pause(2);
    const since = secondsAgo(0);
    await on.close(2);
    await on.edit(3, { title: 'New title' });
    await on.comment(4, 'Hello');
    await on.remove(5);
    await on.create({ title: 'New' });
    expect(await mirror.readChanges(new Date(Math.floor(since.getTime() / 1000) * 1000))).toEqual([2, 3, 4, 6]);
    expect(await mirror.differences(hook.id)).toEqual([{ issue: 5, field: 'exists', mirror: 'true', record: 'false' }]);
    await mirror.readAll();
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  test('API-04 after an outage of 24 hours, the failed events still exist and can be replayed', { tag: '@INT-005' }, async ({ as, newHook, receiver, replay, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await receiver.offline();
    const { number } = await on.create();
    await on.close(number);
    await hook.settled();
    await age(hook, 24);
    await as.root.ok('POST', '/admin/cron/cleanup_hook_task_table');
    await pause(3);
    const open = await hook.status();
    expect(open).toHaveLength(2);
    await receiver.online();
    for (const { uuid } of open) await replay(hook, uuid);
    await hook.waitFor(2);
    await waitFor('both are recovered', async () => (await hook.status()).every((row) => row.recovered));
    expect(await hook.discrepancies()).toEqual([]);
  });

  test('API-05 when the failed events are already deleted, a complete read restores the copy', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const mirror = new IssueMirror(as.alice, repo);
    for (const title of ['One', 'Two', 'Three']) await on.create({ title });
    await hook.waitFor(3);
    await mirror.readAll();
    await receiver.offline();
    await on.close(1);
    await on.edit(2, { title: 'New title', due_date: '2027-01-15T00:00:00Z' });
    await on.remove(3);
    await on.create({ title: 'Four' });
    await hook.settled();
    await age(hook, 8 * 24);
    await as.root.ok('POST', '/admin/cron/cleanup_hook_task_table');
    await waitFor('the clean-up', async () => (await reconcile('04-delivery-status', hook.id)).length === 0);
    await receiver.online();
    expect((await mirror.differences(hook.id)).map((row) => `${row.issue} ${row.field}`)).toEqual(['1 state', '2 due date', '2 title', '3 exists', '4 exists']);
    await mirror.readAll();
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  test('API-06 a complete read also repairs the losses that Gitea does not record', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const mirror = new IssueMirror(as.alice, repo);
    for (const title of ['Redirect', 'Deactivated', 'Subscription lost']) await on.create({ title });
    await hook.waitFor(3);
    await mirror.readAll();
    const settings = `/repos/${repo}/hooks/${hook.id}`;
    receiver.answer(hook.path, { status: 302, headers: { Location: `${hook.path}/login` } });
    await on.close(1);
    await hook.waitFor(4);
    expect(await hook.settled()).toEqual([]); // Gitea believes that it was delivered (BUG-017)
    await as.alice.ok('PATCH', settings, { events: ['issues'], active: false });
    await on.close(2);
    await as.alice.ok('PATCH', settings, { active: true }); // also removes the subscription (BUG-016)
    await on.close(3);
    expect((await mirror.differences(hook.id)).map((row) => `${row.issue} ${row.field}`)).toEqual(['1 state', '2 state', '3 state']);
    await mirror.readAll();
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  test('API-07 a complete read of 120 issues has no gap', { tag: '@INT-009' }, async ({ as, newHook, repo }) => {
    const hook = await newHook({ events: ['push'] }); // only names the repository for the query
    for (let i = 0; i < 12; i++) await Promise.all(Array.from({ length: 10 }, (_, k) => issues(as.alice, repo).create({ title: `Issue ${i}-${k}` })));
    const mirror = new IssueMirror(as.alice, repo);
    const began = Date.now();
    await mirror.readAll();
    const measured = `120 issues read with ${mirror.requests} requests in ${((Date.now() - began) / 1000).toFixed(1)} s`;
    test.info().annotations.push({ type: 'measured', description: measured });
    console.log(measured);
    expect(mirror.issues.size).toBe(120);
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  test('API-08 a token that can only read issues is sufficient', { tag: ['@INT-008', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const { number } = await issues(as.alice, repo).create();
    const name = `reconciliation-${Date.now()}`;
    const { sha1 } = await Api.withPassword('alice', PASSWORD).ok('POST', '/users/alice/tokens', { name, scopes: ['read:issue'] });
    const reader = Api.withToken(sha1);
    const mirror = new IssueMirror(reader, repo); // a private repository
    await mirror.readAll();
    await mirror.refresh(number);
    expect(await mirror.differences(hook.id)).toEqual([]);
    expect((await reader.send('PATCH', `/repos/${repo}/issues/${number}`, { state: 'closed' })).status).toBe(403);
  });

  test('API-09 missed comments and status changes can be read later', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    await pause(2);
    const since = encodeURIComponent(new Date(Math.floor(Date.now() / 1000) * 1000).toISOString());
    receiver.answer(hook.path, { status: 503 });
    await on.comment(number, 'During the outage');
    await on.close(number);
    await on.reopen(number);
    await on.close(number);
    const comments = await as.alice.ok('GET', `/repos/${repo}/issues/comments?since=${since}`);
    expect(comments.map((comment: any) => comment.body)).toEqual(['During the outage']);
    const timeline = await as.alice.ok('GET', `/repos/${repo}/issues/${number}/timeline?since=${since}`);
    expect(timeline.map((entry: any) => entry.type)).toEqual(['comment', 'close', 'reopen', 'close']);
  });

  test('API-10 events as hints: late, repeated and overtaken events leave the correct status', { tag: ['@INT-006', '@INT-007', '@INT-009'] }, async ({ as, newHook, receiver, replay, repo, webhookWorkers }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const mirror = new IssueMirror(as.alice, repo);
    const { number } = await on.create();
    await hook.waitFor(1);
    // Every "closed" is processed late, so with several workers it is overtaken by "reopened".
    const reads: Promise<void>[] = [];
    receiver.answer(hook.path, ({ payload }) => {
      const delayMs = payload.action === 'closed' ? 1500 : 0;
      reads.push(pause(delayMs / 1000).then(() => mirror.refresh(payload.issue.number)));
      return { delayMs };
    });
    for (let i = 0; i < 3; i++) {
      await on.close(number);
      await on.reopen(number);
    }
    await hook.waitFor(7, 60);
    await hook.settled();
    const firstClosed = hook.received.find((d) => d.payload.action === 'closed')!;
    await replay(hook, firstClosed.uuid); // an old event arrives last
    await hook.waitFor(8);
    await Promise.all(reads);
    // A receiver that copies the status from the last event would be wrong here ...
    const copied = (await hook.discrepancies()).map((row) => row.discrepancy);
    expect(copied).toContain('wrong final status');
    expect(copied).toContain('repeated');
    // ... and the copy that reads the issue again is correct.
    expect(await mirror.differences(hook.id), `${webhookWorkers} worker(s)`).toEqual([]);
  });
});
