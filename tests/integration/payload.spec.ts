import { reconcile, readOnly } from '../../support/reconciliation.ts';
import { expect, issues, test } from '../../support/integration.ts';

const TEXT = 'Æøå, "quotes", \'single\', back\\slash, 日本語, 🚀\n\n<script>alert(1)</script> & 100 %';

test.describe('Payloads', () => {
  test('PAY-01 the events match the database records', { tag: ['@INT-002', '@INT-003'] }, async ({ as, newHook, newRepository }) => {
    // A private repository of a person and one of an organization, both with the same issue numbers.
    for (const owner of ['alice', 'acme'] as const) {
      const repo = await newRepository({ owner });
      const hook = await newHook({ repo });
      const on = issues(as.alice, repo);
      const first = await on.create({ title: TEXT.split('\n')[0], body: TEXT });
      const second = await on.create();
      const comment = await on.comment(first.number, TEXT);
      await on.editComment(comment.id, `${TEXT} (edited)`);
      await on.edit(second.number, { title: 'New title', body: TEXT });
      await on.close(second.number);
      await hook.waitFor(7);
      await hook.settled();
      expect(await reconcile('01-payload-vs-records', hook.id), owner).toEqual([]);

      // The same without the SQL file: identifiers read directly from the tables.
      const [id, repoId] = (await readOnly(`select i.id, i.repo_id from issue i join repository r on r.id = i.repo_id
        where r.owner_name = '${owner}' and r.name = '${repo.split('/')[1]}' and i.index = ${second.number}`)).split('|').map(Number);
      expect(hook.received.at(-1)!.payload).toMatchObject({
        action: 'closed', number: second.number, issue: { id, number: second.number, state: 'closed', title: 'New title', body: TEXT },
        repository: { id: repoId, full_name: repo, private: true }, sender: { login: 'alice' },
      });
    }
  });

  test('PAY-02 the receiver gets exactly what Gitea has recorded', { tag: ['@INT-002', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hooks = [await newHook(), await newHook({ contentType: 'form' })];
    const on = issues(as.alice, repo);
    const { number } = await on.create({ body: TEXT });
    await on.close(number);
    for (const hook of hooks) {
      await hook.waitFor(2);
      await hook.settled();
      expect(await hook.discrepancies()).toEqual([]); // compares the MD5 of every event
    }
    expect(hooks[1].received[0].headers['content-type']).toBe('application/x-www-form-urlencoded');
  });

  test('PAY-03 events after a new repository name contain the new name', { tag: '@INT-002' }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    const name = `${repo.split('/')[1]}-renamed`;
    await as.alice.ok('PATCH', `/repos/${repo}`, { name });
    await issues(as.alice, `alice/${name}`).close(number);
    await hook.waitFor(2);
    await hook.settled();
    const [before, after] = hook.received.map((d) => d.payload.repository);
    expect(after.full_name).toBe(`alice/${name}`);
    expect(after.id).toBe(before.id); // the ID is the stable key, not the name
    expect(await reconcile('01-payload-vs-records', hook.id)).toEqual([]);
  });
});
