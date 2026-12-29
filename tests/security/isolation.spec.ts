import { Api } from '../../support/api.ts';
import { sshUrl } from '../../support/git.ts';
import { git } from '../../support/git.ts';
import { expect, newToken, permit, test, unchanged, type Vault } from '../../support/security.ts';
import type { User } from '../../seed/accounts.ts';

/** bob and wendy have high permissions in one repository and none in the other one. */
test.describe('Two private repositories of the same owner', { tag: ['@SEC-004', '@SEC-009'] }, () => {
  /** Requests to the own repository with the numbers of objects of the other one. */
  const requests = (own: Vault, other: Vault): [string, string, unknown?][] => [
    ['GET', `issues/comments/${other.comment}`], ['PATCH', `issues/comments/${other.comment}`, { body: 'x' }], ['DELETE', `issues/comments/${other.comment}`],
    ['GET', `issues/comments/${other.comment}/reactions`], ['POST', `issues/comments/${other.comment}/reactions`, { content: 'heart' }],
    ['GET', `issues/${own.issue}/assets/${other.attachment.id}`], ['DELETE', `issues/${own.issue}/assets/${other.attachment.id}`],
    ['GET', `labels/${other.label}`], ['PATCH', `labels/${other.label}`, { name: 'x' }], ['DELETE', `labels/${other.label}`],
    ['GET', `milestones/${other.milestone}`], ['PATCH', `milestones/${other.milestone}`, { title: 'x' }], ['DELETE', `milestones/${other.milestone}`],
    ['PATCH', `issues/${own.issue}`, { milestone: other.milestone }], ['POST', `issues/${own.issue}/labels`, { labels: [other.label] }],
    ['GET', `releases/${other.release}`], ['PATCH', `releases/${other.release}`, { name: 'x' }], ['DELETE', `releases/${other.release}`], ['GET', `releases/${own.release}/assets/${other.asset}`],
    ['DELETE', `releases/${own.release}/assets/${other.asset}`], ['GET', `hooks/${other.hook}`], ['PATCH', `hooks/${other.hook}`, { active: true }], ['DELETE', `hooks/${other.hook}`],
    ['GET', `keys/${other.key}`], ['DELETE', `keys/${other.key}`],
    ['GET', `git/commits/${other.commit}`], ['GET', `git/trees/${other.commit}`], ['GET', `contents/secret.txt?ref=${other.commit}`], ['GET', `compare/main...alice/${other.name}:main`],
    ['POST', 'pulls', { title: 'x', base: 'main', head: `alice/${other.name}:main` }],
    ['POST', `issues/${own.issue}/dependencies`, { owner: 'alice', repo: other.name, index: other.issue }], ['POST', `issues/${own.issue}/blocks`, { owner: 'alice', repo: other.name, index: other.issue }],
  ];

  for (const user of ['bob', 'wendy'] as const) {
    test(`ISO-01 ${user} cannot reach objects of the other repository by their number`, async ({ as, newVault, vault }) => {
      const other = await newVault('other');
      const leaks: string[] = [];
      await unchanged(async () => {
        for (const [method, path, body] of requests(vault, other)) {
          const reply = await as[user].send(method, `/repos/${vault.repo}/${path}`, body);
          if (JSON.stringify(reply.body ?? '').includes(other.marker)) leaks.push(`${method} ${path}`);
          // Deleting or adding a label that does not belong to the repository is accepted and does nothing.
          if (reply.status < 300 && !/labels/.test(path)) leaks.push(`${method} ${path}: ${reply.status}`);
        }
      });
      expect(leaks).toEqual([]);
    });
  }

  test('ISO-02 no page, address, token or key of bob opens the other repository', async ({ as, created, http, newVault, session, sshAs, vault }) => {
    const other = await newVault('other');
    const token = (await newToken('bob', ['all'])).sha1;
    const basic = Api.withPassword('bob', token);
    const pages = [`/${other.repo}`, `/${other.repo}/issues/${other.issue}`, `/attachments/${other.attachment.uuid}`, `/${vault.repo}/attachments/${other.attachment.uuid}`,
      `/${vault.repo}/commit/${other.commit}`, `/${vault.repo}/compare/main...alice/${other.name}:main`, `/${vault.repo}/settings/hooks/${other.hook}`];
    for (const page of pages) {
      const response = await session.bob.get(page);
      expect(response.status, page).toBe(404);
      expect(await response.text(), page).not.toContain(other.marker);
    }
    expect((await Api.withToken(token).get(`/repositories/${other.id}`)).status).toBe(404);
    expect((await basic.raw('GET', `/${vault.repo}.git/info/lfs/objects/${other.lfs.oid}`)).status).toBe(404);
    expect((await git(['ls-remote', http('writer', other.repo)])).code).not.toBe(0);
    expect((await git(['ls-remote', sshUrl(other.repo)], sshAs('bob'))).code).not.toBe(0);
    // A text that mentions the other repository shows only what bob wrote himself.
    await as.bob.ok('POST', `/repos/${vault.repo}/issues/${vault.issue}/comments`, { body: `${other.repo}#${other.issue} and ${other.repo}@${other.commit}` });
    expect(await (await session.bob.get(`/${vault.repo}/issues/${vault.issue}`)).text()).not.toContain(other.marker);
    expect(Object.keys(created.tokens)).toContain('bob');
  });

  test('ISO-03 an LFS object of the other repository cannot be claimed without its content', async ({ created, newVault, vault }) => {
    const other = await newVault('other');
    const bob = Api.withPassword('bob', created.tokens.bob);
    const type = { Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/vnd.git-lfs+json' };
    const batch = async (operation: string) => (await (await bob.raw('POST', `/${vault.repo}.git/info/lfs/objects/batch`, { operation, transfers: ['basic'], objects: [other.lfs] }, type)).json() as any).objects[0];
    expect((await batch('download')).error?.code).toBe(404);
    // Gitea asks for the upload although it has the object. Otherwise it would confirm that it exists.
    expect((await batch('upload')).actions?.upload).toBeTruthy();
    expect((await bob.raw('GET', `/${vault.repo}.git/info/lfs/objects/${other.lfs.oid}`)).status).toBe(404);
  });

  test('ISO-04 a lost permission in one repository does not affect the other one', async ({ as, newVault, vault }) => {
    const other = await newVault('other');
    const status = async (user: User) => [(await as[user].get(`/repos/${vault.repo}`)).status, (await as[user].get(`/repos/${other.repo}`)).status];
    await permit(as.alice, other.repo, 'bob', 'read');
    expect(await status('bob')).toEqual([200, 200]);
    await as.alice.ok('DELETE', `/repos/${vault.repo}/collaborators/bob`);
    expect(await status('bob')).toEqual([404, 200]);
    expect((await as.bob.get(`/repos/${other.repo}`)).body.permissions).toEqual({ admin: false, push: false, pull: true });
  });
});
