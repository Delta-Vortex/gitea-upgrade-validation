import { sql } from '../../environment/deployment.ts';
import { PASSWORD } from '../../seed/accounts.ts';
import { Api } from '../../support/api.ts';
import { IssueMirror, type Reader } from '../../support/issue-mirror.ts';
import { waitFor } from '../../support/process.ts';
import { reconcile } from '../../support/reconciliation.ts';
import { expect, issues, pause, test, type Hook } from '../../support/integration.ts';

const HOUR = 3600;
/** Makes the recorded deliveries older. The issues are not changed. */
const age = (hook: Hook, hours: number) => sql(`update hook_task set delivered = delivered - ${hours * HOUR} * 1000000000::bigint where hook_id = ${hook.id}`);
const secondsAgo = (seconds: number) => new Date(Date.now() - seconds * 1000);

/** The start of the current second, because the API filters by whole seconds. */
const thisSecond = () => new Date(Math.floor(Date.now() / 1000) * 1000);
const isList = (path: string) => path.includes('/issues?');

/** The real API, but a test can hold back or replace single answers. */
function controlled(api: Reader, intercept: (path: string, answer: () => ReturnType<Reader['get']>) => ReturnType<Reader['get']>): Reader {
  return { get: (path) => intercept(path, () => api.get(path)) };
}

/** A point that a test opens. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
}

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

  test('API-11 after failed reads, the next read of the same issue works again', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await on.create();
    let failure: 'none' | 'network' | 'status' | 'hanging' = 'none';
    const mirror = new IssueMirror(controlled(as.alice, async (_, answer) => {
      if (failure === 'network') throw new Error('connection refused');
      if (failure === 'status') return { status: 503, body: null };
      if (failure === 'hanging') return new Promise(() => {});
      return answer();
    }), repo, 500);
    await mirror.readAll();
    let state = 'open';
    for (const [kind, message] of [['network', /refused/], ['status', /status 503/], ['hanging', /No answer/]] as const) {
      state = state === 'open' ? 'closed' : 'open';
      await on.edit(1, { state });
      const before = mirror.requests;
      failure = kind;
      // Two events arrive while the API does not work. Both reads are really tried.
      const results = await Promise.allSettled([mirror.refresh(1), mirror.refresh(1)]);
      expect(results.map((r) => r.status === 'rejected' && message.test(r.reason.message)), kind).toEqual([true, true]);
      expect(mirror.requests - before, `${kind}: requests`).toBe(2);
      expect(await mirror.differences(hook.id), `${kind}: the old value is kept`).toMatchObject([{ issue: 1, field: 'state' }]);
      failure = 'none';
      await mirror.refresh(1);
      expect(await mirror.differences(hook.id), `${kind}: after the next event`).toEqual([]);
    }
  });

  test('API-12 a failed reconciliation changes nothing and can be repeated', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    for (let i = 1; i <= 60; i++) await on.create({ title: `Issue ${i}` }); // two pages
    let failing = false;
    const mirror = new IssueMirror(controlled(as.alice, (path, answer) => {
      if (failing && (path.includes('page=2') || !isList(path))) throw new Error('connection refused');
      return answer();
    }), repo);
    await mirror.readAll();
    await pause(2);
    const since = thisSecond();
    for (let i = 1; i <= 55; i++) await on.edit(i, { title: `New title ${i}` });
    await on.remove(60);
    const before = JSON.stringify([...mirror.issues]);
    failing = true;
    await expect(mirror.refresh(1)).rejects.toThrow('refused'); // an event whose read fails
    await expect(mirror.readChanges(since)).rejects.toThrow('refused');
    await expect(mirror.readAll()).rejects.toThrow('refused');
    expect(JSON.stringify([...mirror.issues]), 'copy after the failures').toBe(before);
    failing = false;
    expect(await mirror.readChanges(since)).toHaveLength(55); // also corrects the failed read of issue 1
    expect(await mirror.differences(hook.id)).toEqual([{ issue: 60, field: 'exists', mirror: 'true', record: 'false' }]);
    await mirror.readAll();
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  for (const method of ['readAll', 'readChanges'] as const) {
    test(`API-13 an event during ${method} is not replaced by the older list`, { tag: ['@INT-006', '@INT-007', '@INT-009'] }, async ({ as, newHook, repo }) => {
      const hook = await newHook();
      const on = issues(as.alice, repo);
      const start = thisSecond();
      for (const title of ['Closed', 'Deleted', 'Not changed']) await on.create({ title });
      const answered = gate();
      const release = gate();
      let hold = false;
      const mirror = new IssueMirror(controlled(as.alice, async (path, answer) => {
        const result = await answer();
        if (hold && isList(path) && path.includes('page=1')) {
          answered.open(); // Gitea has answered with the old values, but the answer is still on its way
          await release.opened;
        }
        return result;
      }), repo);
      await mirror.readAll();
      hold = true;
      const reconciliation = mirror[method](start);
      await answered.opened;
      await on.close(1);
      await on.remove(2);
      await on.create({ title: 'New' });
      await Promise.all([1, 2, 4].map((number) => mirror.refresh(number)));
      expect(await mirror.differences(hook.id), 'after the events').toEqual([]);
      release.open();
      await reconciliation;
      expect(await mirror.differences(hook.id), 'after the older list').toEqual([]);
    });
  }

  test('API-14 a slow read after an event does not replace the newer list', { tag: ['@INT-006', '@INT-007', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await on.create();
    const answered = gate();
    const release = gate();
    let hold = true;
    const mirror = new IssueMirror(controlled(as.alice, async (path, answer) => {
      const result = await answer();
      if (hold && !isList(path)) {
        hold = false;
        answered.open();
        await release.opened;
      }
      return result;
    }), repo);
    const slow = mirror.refresh(1); // reads "open"
    await answered.opened;
    await on.close(1);
    await mirror.readAll(); // reads "closed"
    release.open();
    await slow;
    expect(mirror.issues.get(1)!.state).toBe('closed');
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  test('API-15 reconciliation during continuous changes ends with a correct copy', { tag: ['@INT-006', '@INT-007', '@INT-009'] }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    for (let i = 1; i <= 8; i++) await on.create({ title: `Issue ${i}` });
    await hook.waitFor(8);
    const reads: Promise<void>[] = [];
    // Every answer of the API is delayed by a different time, so that they overtake each other.
    let n = 0;
    const mirror = new IssueMirror(controlled(as.alice, async (_, answer) => {
      const result = await answer();
      await pause([0.3, 0, 0.15, 0.05][n++ % 4]);
      return result;
    }), repo);
    receiver.answer(hook.path, ({ payload }) => {
      reads.push(mirror.refresh(payload.issue.number));
      return {};
    });
    let changing = true;
    const reconciling = (async () => { while (changing) await mirror.readAll(); })();
    for (let round = 0; round < 6; round++) {
      await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((number) => on.edit(number, { state: round % 2 ? 'open' : 'closed', title: `Issue ${number}, round ${round}` })));
    }
    await hook.waitFor(8 + 6 * 16, 60);
    changing = false;
    await reconciling;
    await Promise.all(reads);
    expect(await mirror.differences(hook.id)).toEqual([]);
  });

  test('API-16 the current status can be restored, but not the complete history of the events', { tag: ['@INT-005', '@INT-009'] }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await on.create({ title: 'First title', body: 'First text' });
    await hook.waitFor(1);
    const mirror = new IssueMirror(as.alice, repo);
    await receiver.offline();
    await on.edit(1, { title: 'Second title' });
    await on.edit(1, { body: 'Second text' });
    await on.edit(1, { body: 'Third text' });
    const kept = await on.comment(1, 'First version of the comment');
    await on.editComment(kept.id, 'Second version of the comment');
    const deleted = await on.comment(1, 'Deleted comment');
    await on.deleteComment(deleted.id);
    await on.close(1);
    await on.reopen(1);
    await on.create({ title: 'Deleted issue' });
    await on.remove(2);
    await hook.settled();
    expect((await hook.status()).map((row) => `${row.event_type} ${row.action}`), 'events that nobody has received').toEqual([
      'issues edited', 'issues edited', 'issues edited', 'issue_comment created', 'issue_comment edited', 'issue_comment created',
      'issue_comment deleted', 'issues closed', 'issues reopened', 'issues opened', 'issues deleted',
    ]);
    await receiver.online();

    // The current status is complete ...
    await mirror.readAll();
    expect(await mirror.differences(hook.id)).toEqual([]);
    // ... and the timeline contains the changes of the title and the status.
    const timeline = await as.alice.ok('GET', `/repos/${repo}/issues/1/timeline`);
    expect(timeline.map((entry: any) => entry.type)).toEqual(['change_title', 'comment', 'close', 'reopen']);
    // Not in the API any more: older texts, the deleted comment and the deleted issue.
    const issue = await as.alice.ok('GET', `/repos/${repo}/issues/1`);
    const everything = JSON.stringify([timeline, issue, await as.alice.ok('GET', `/repos/${repo}/issues/comments`)]);
    expect(everything).toContain('Third text');
    expect(everything).toContain('Second version of the comment');
    for (const lost of ['First text', 'Second text', 'First version of the comment', 'Deleted comment', 'Deleted issue']) expect(everything).not.toContain(lost);
    expect((await as.alice.get(`/repos/${repo}/issues/2`)).status).toBe(404);
  });
});
