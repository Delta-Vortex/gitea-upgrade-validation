import { READER, readOnly, reconcile } from '../../support/reconciliation.ts';
import { expect, issues, test } from '../../support/integration.ts';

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
});
