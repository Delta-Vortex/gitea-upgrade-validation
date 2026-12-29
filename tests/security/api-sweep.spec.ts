import { address, body, operations, type Operation } from '../../support/api-operations.ts';
import { Api } from '../../support/api.ts';
import { answer, changes, expect, permit, quietState, state, test, unchanged, type Vault } from '../../support/security.ts';

/**
 * Every operation on a repository that the running version lists in its own API description, 255 in 1.25.5.
 * A new version is tested with its new operations, without a change here.
 */
const label = ({ method, path }: Operation) => `${method} ${path}`;
const send = (api: Api, operation: Operation, vault: Vault, repo = vault.repo) =>
  api.raw(operation.method, `/api/v1${address(operation, vault, repo)}${operation.method === 'POST' && operation.path.endsWith('/assets') ? '?name=uv.txt' : ''}`, body(operation, vault));

/** What a read-only collaborator may change. Everything belongs to the discussion or to carol herself. */
const READER_MAY = [
  'POST /forks', 'POST /issues', 'POST /issues/{index}/comments', 'POST /issues/{index}/reactions', 'DELETE /issues/{index}/reactions',
  'POST /issues/comments/{id}/reactions', 'DELETE /issues/comments/{id}/reactions', 'PUT /issues/{index}/subscriptions/{user}', 'DELETE /issues/{index}/subscriptions/{user}',
  'POST /pulls', 'POST /pulls/{index}/reviews', 'POST /pulls/{index}/requested_reviewers', 'DELETE /pulls/{index}/requested_reviewers',
  'PUT /subscription', 'DELETE /subscription', 'PUT /notifications',
  'POST /file-contents', // reads several files, changes nothing
];
/** What only administrators may read. */
const ADMINISTRATION = /^GET \/(hooks|keys|branch_protections|tag_protections|push_mirrors|actions\/(secrets|variables|runners|runs|jobs))(\/|$)/;

/**
 * The test data has no object for these operations, or Gitea refuses them to everybody here. So the control
 * cannot show that the request itself is valid. Merging is covered by the permissions matrix.
 */
const NO_CONTROL = [
  'DELETE /actions/artifacts/{artifact_id}', 'DELETE /actions/runners/{runner_id}', 'DELETE /actions/runs/{run}', 'POST /actions/workflows/{workflow_id}/dispatches',
  'PUT /actions/workflows/{workflow_id}/disable', 'PUT /actions/workflows/{workflow_id}/enable', 'PATCH /hooks/git/{id}', 'DELETE /hooks/git/{id}',
  'DELETE /issues/comments/{id}', 'PATCH /issues/comments/{id}/assets/{attachment_id}', 'DELETE /issues/comments/{id}/assets/{attachment_id}',
  'POST /issues/{index}/dependencies', 'DELETE /issues/{index}/dependencies', 'DELETE /issues/{index}/stopwatch/delete', 'DELETE /issues/{index}/times/{id}',
  'POST /merge-upstream', 'POST /mirror-sync', 'POST /push_mirrors', 'POST /pulls/{index}/merge', 'DELETE /pulls/{index}/merge', 'POST /pulls/{index}/reviews/{id}',
  'DELETE /pulls/{index}/reviews/{id}', 'POST /pulls/{index}/reviews/{id}/dismissals', 'POST /pulls/{index}/reviews/{id}/undismissals', 'DELETE /releases/tags/{tag}',
  'PATCH /tag_protections/{id}', 'DELETE /tag_protections/{id}', 'PUT /teams/{team}', 'DELETE /teams/{team}', 'POST /transfer/accept', 'POST /transfer/reject',
];

test.describe('Complete API of a private repository', () => {
  for (const role of ['anonymous', 'outsider'] as const) {
    test(`SWEEP-01 ${role}: every operation answers as if the repository did not exist and changes nothing`, { tag: ['@SEC-002', '@SEC-009'] }, async ({ as, sharedVault: vault }) => {
      const api = role === 'anonymous' ? new Api() : as.dave;
      const all = await operations();
      expect(all.length).toBeGreaterThan(200);
      const wrong: Record<string, string> = {};
      await unchanged(async () => {
        for (const operation of all) {
          const missing = 'alice/uv-does-not-exist';
          const actual = await answer(await send(api, operation, vault), vault.repo);
          const expected = await answer(await send(api, operation, vault, missing), missing);
          if (!actual.startsWith('404 ') || actual !== expected || actual.includes(vault.marker)) wrong[label(operation)] = `${actual.slice(0, 100)} / ${expected.slice(0, 100)}`;
        }
      });
      expect(wrong).toEqual({});
    });
  }

  test('SWEEP-02 a read-only collaborator changes nothing except the discussion', { tag: ['@SEC-003', '@SEC-009'] }, async ({ as, vault }) => {
    const all = (await operations()).filter(({ method }) => method !== 'GET' && method !== 'HEAD');
    const refused = all.filter((operation) => !READER_MAY.includes(label(operation)));
    expect(all.length - refused.length, 'all exceptions exist').toBe(READER_MAY.length);
    const allowed: Record<string, number> = {};
    await unchanged(async () => {
      for (const operation of refused) {
        const { status } = await send(as.carol, operation, vault);
        if (![403, 404, 405].includes(status)) allowed[label(operation)] = status;
      }
    });
    expect(allowed).toEqual({});
  });

  test('SWEEP-03 administrative data is hidden from collaborators without administration', { tag: ['@SEC-001', '@SEC-003'] }, async ({ as, sharedVault: vault }) => {
    const administration = (await operations()).filter((operation) => ADMINISTRATION.test(label(operation)) && !operation.path.startsWith('/actions/runs/'));
    expect(administration.length).toBeGreaterThan(12);
    const open: Record<string, number> = {};
    for (const user of ['carol', 'bob'] as const) {
      for (const operation of administration) {
        const { status } = await send(as[user], operation, vault);
        if (![403, 404].includes(status)) open[`${user} ${label(operation)}`] = status;
      }
    }
    expect(open).toEqual({});
  });

  test('SWEEP-04 control: the same requests work for the owner', { tag: ['@SEC-009', '@SEC-010'] }, async ({ as, newVault }) => {
    test.setTimeout(400_000);
    // Without this test, a request with wrong input would look like a correct refusal in the tests above.
    const vault = await newVault('control');
    await permit(as.alice, vault.repo, 'bob', 'write');
    const order = ['POST', 'PUT', 'PATCH', 'DELETE'];
    const depth = ({ path }: Operation) => path.split('/').length;
    const last = ({ method, path }: Operation) => (path === '/transfer' ? 1 : method === 'DELETE' && path === '/' ? 2 : 0);
    const all = (await operations()).filter(({ method }) => order.includes(method))
      .sort((a, b) => last(a) - last(b) || Number(a.path === '/releases/tags/{tag}') - Number(b.path === '/releases/tags/{tag}') || order.indexOf(a.method) - order.indexOf(b.method) || (a.method === 'DELETE' ? depth(b) - depth(a) : 0));
    const failed: string[] = [];
    for (const operation of all) {
      const { status } = await send(as.alice, operation, vault);
      if (status > 299 && !NO_CONTROL.includes(label(operation))) failed.push(`${label(operation)} ${status}`);
    }
    expect(failed).toEqual([]);
    expect(all.length - NO_CONTROL.length, 'operations with a control').toBeGreaterThan(95);
  });

  test('SWEEP-05 control: a permitted change and a leaked text are noticed', { tag: '@SEC-010' }, async ({ as, sharedVault: vault }) => {
    const before = await quietState();
    await as.carol.ok('POST', `/repos/${vault.repo}/issues/${vault.issue}/comments`, { body: 'noticed' });
    expect(changes(before, await state())).toContain('table comment');
    const reply = await answer(await as.carol.raw('GET', `/api/v1/repos/${vault.repo}/raw/secret.txt`), vault.repo);
    expect(reply.startsWith('200 ')).toBe(true);
    expect(await answer(await as.dave.raw('GET', `/api/v1/repos/${vault.repo}/raw/secret.txt`), vault.repo)).not.toBe(reply);
  });
});
