import type { User } from '../../seed/accounts.ts';
import { baseURL } from '../../environment/config.ts';
import { lfsPointer } from '../../seed/lfs.ts';
import { Api } from '../../support/api.ts';
import { git, httpUrl, sshUrl } from '../../support/git.ts';
import { expectBehaviour, knownDefect } from '../../support/known-defect.ts';
import { authorizeOAuth, expect, lfsAuthorization, newToken, pause, permit, remove, test as base, unique, waitFor, WorkingCopy, writeFile, WebSession } from '../../support/security.ts';

// Confirmed defects of Gitea 1.25.5 (docs/security/BUG-REPORTS.md). These tests fail until the defects are
// fixed. The precondition of a test is checked before the behaviour is compared.

const test = base.extend<{ publicRepository: (name?: string) => Promise<string>; fork: (user: User, repo: string) => Promise<string> }>({
  publicRepository: async ({ as }, use) => use(async (name = unique('public')) => {
    await as.alice.ok('POST', '/user/repos', { name, private: false, auto_init: true, default_branch: 'main' });
    return `alice/${name}`;
  }),
  fork: async ({ as }, use) => use(async (user, repo) => {
    const { full_name } = await as[user].ok('POST', `/repos/${repo}/forks`, { name: unique('fork') });
    await waitFor('the fork has its branch', async () => (await as[user].get(`/repos/${full_name}/branches/main`)).status === 200);
    return full_name as string;
  }),
});
const list = (names: string[]) => names.join(', ') || 'nothing';

test.describe('BUG-023', { tag: ['@SEC-002', '@SEC-006'] }, () => {
  const NEW = 'created after the removal';
  for (const channel of ['REST API', 'browser'] as const) {
    test(`a fork cannot be updated from a repository without access, ${channel}`, knownDefect('BUG-023', 'the fork contains the new file'), async ({ as, fork, session, vault }) => {
      const own = await fork('carol', vault.repo);
      await remove(as.alice, vault.repo, 'carol');
      await writeFile(as.alice, vault.repo, 'new.txt', NEW);
      expect((await as.carol.get(`/repos/${vault.repo}/raw/new.txt`)).status, 'direct access is refused').toBe(404);
      if (channel === 'browser') await session.carol.post(`/${own}/branches/merge-upstream?branch=main`);
      else await as.carol.send('POST', `/repos/${own}/merge-upstream`, { branch: 'main' });
      const { body } = await as.carol.get(`/repos/${own}/raw/new.txt`);
      expectBehaviour(body === NEW ? 'the fork contains the new file' : 'no new content', 'no new content');
    });
  }

  test('a fork of a public repository gets nothing after the repository became private', knownDefect('BUG-023', 'the fork contains the new file'), async ({ as, fork, publicRepository }) => {
    const repo = await publicRepository();
    const own = await fork('dave', repo); // dave never had a permission
    await as.alice.ok('PATCH', `/repos/${repo}`, { private: true });
    await writeFile(as.alice, repo, 'new.txt', NEW);
    expect((await as.dave.get(`/repos/${repo}`)).status).toBe(404);
    await as.dave.send('POST', `/repos/${own}/merge-upstream`, { branch: 'main' });
    const { body } = await as.dave.get(`/repos/${own}/raw/new.txt`);
    expectBehaviour(body === NEW ? 'the fork contains the new file' : 'no new content', 'no new content');
  });
});

test.describe('BUG-024', { tag: ['@SEC-003', '@SEC-009'] }, () => {
  for (const [title, isPrivate, user] of [['a read-only collaborator', true, 'carol'], ['a user without any permission, public repository,', false, 'dave']] as const) {
    test(`${title} cannot change the wiki with Git over HTTP`, knownDefect('BUG-024', 'the page is overwritten'), async ({ as, created, publicRepository, sshAs, vault }) => {
      const repo = isPrivate ? vault.repo : await publicRepository();
      if (!isPrivate) await as.alice.ok('POST', `/repos/${repo}/wiki/new`, { title: 'Home', content_base64: Buffer.from('original').toString('base64') });
      const page = async () => Buffer.from((await as.alice.ok('GET', `/repos/${repo}/wiki/page/Home`)).content_base64, 'base64').toString();
      const before = await page();
      const url = httpUrl(user, created.tokens[user], `${repo}.wiki`);
      const copy = await WorkingCopy.clone(url);
      await copy.commit(user, 'Not allowed', { 'Home.md': 'overwritten' });
      // The other two ways refuse it.
      expect((await as[user].send('PATCH', `/repos/${repo}/wiki/page/Home`, { title: 'Home', content_base64: 'eA==' })).status).toBe(403);
      expect((await copy.tryPush(sshUrl(`${repo}.wiki`), 'HEAD:main')).code).toBe(128);
      expect((await git(['ls-remote', sshUrl(`${repo}.wiki`)], sshAs(user))).code).toBe(0);
      await copy.tryPush(url, 'HEAD:main');
      copy.remove();
      const after = await page();
      expectBehaviour(after === before ? 'the page is unchanged' : `the page is ${after}`, 'the page is unchanged');
    });
  }
});

test.describe('BUG-025', { tag: '@SEC-008B' }, () => {
  /** Private content that a token can download outside the API. */
  const downloads = async (api: Api, vault: { repo: string; marker: string; attachment: { uuid: string } }) => {
    const found: string[] = [];
    for (const [name, path] of [['file', `/${vault.repo}/raw/branch/main/secret.txt`], ['release file', `/${vault.repo}/releases/download/v1/secret.txt`], ['attachment', `/attachments/${vault.attachment.uuid}`]]) {
      if ((await (await api.raw('GET', path)).text()) === vault.marker) found.push(name);
    }
    if ((await api.raw('GET', `/${vault.repo}/archive/main.zip`)).status === 200) found.push('archive');
    return list(found);
  };
  const ALL = 'file, release file, attachment, archive';

  for (const scopes of [['read:user'], ['public-only', 'read:repository']]) {
    test(`a token with ${scopes.join(' and ')} cannot download private content`, knownDefect('BUG-025', ALL), async ({ vault }) => {
      const api = Api.withToken((await newToken('bob', scopes)).sha1);
      expect((await api.get(`/repos/${vault.repo}/contents/secret.txt`)).status, 'the API refuses it').toBeGreaterThan(400);
      expectBehaviour(await downloads(api, vault), 'nothing');
    });
  }

  test('an OAuth application with read:user cannot download private content', knownDefect('BUG-025', ALL), async ({ as, session, vault }) => {
    const api = new Api(`Bearer ${(await authorizeOAuth(as.alice, session.bob, 'read:user')).accessToken}`);
    expect((await api.get(`/repos/${vault.repo}`)).status, 'the API refuses it').toBeGreaterThan(400);
    expectBehaviour(await downloads(api, vault), 'nothing');
  });

  for (const scope of ['read:user', 'read:repository']) {
    test(`a token with ${scope} cannot push`, knownDefect('BUG-025', 'the commit is in the repository'), async ({ as, created, vault }) => {
      const { sha1 } = await newToken('bob', [scope]);
      const copy = await WorkingCopy.clone(httpUrl('bob', created.tokens.bob, vault.repo));
      const commit = await copy.commit('bob', 'Not allowed', { 'scope.txt': 'text' });
      expect((await copy.tryPush(httpUrl('bob', sha1, vault.repo), 'HEAD:main')).stderr, 'refused with user name and token').toContain('403');
      await copy.git('config', 'http.extraHeader', `Authorization: token ${sha1}`);
      await copy.tryPush(`${baseURL}/${vault.repo}.git`, 'HEAD:main');
      copy.remove();
      const head = (await as.alice.ok('GET', `/repos/${vault.repo}/branches/main`)).commit.id;
      expectBehaviour(head === commit ? 'the commit is in the repository' : 'the push is refused', 'the push is refused');
    });
  }
});

test.describe('BUG-026', { tag: ['@SEC-005', '@SEC-006'] }, () => {
  test('an LFS authorization ends when the user is removed', knownDefect('BUG-026', 'object, file names of new locks'), async ({ as, created, sshAs, vault }) => {
    const headers = await lfsAuthorization(sshAs('bob'), vault.repo, 'download');
    await remove(as.alice, vault.repo, 'bob');
    const locked = `${unique('new')}.psd`;
    const type = { Accept: headers.Accept, 'Content-Type': headers['Content-Type'] };
    expect((await Api.withPassword('alice', created.tokens.alice).raw('POST', `/${vault.repo}.git/info/lfs/locks`, { path: locked }, type)).status).toBe(201);
    await expect(lfsAuthorization(sshAs('bob'), vault.repo, 'download'), 'a new authorization is refused').rejects.toThrow(/not authorized|no "(read|write)" permission/);
    const get = async (path: string) => (await new Api().raw('GET', `/${vault.repo}.git/info/lfs/${path}`, undefined, headers)).text();
    const visible = [];
    if ((await get(`objects/${vault.lfs.oid}`)) === `LFS ${vault.marker}`) visible.push('object');
    if ((await get('locks')).includes(locked)) visible.push('file names of new locks');
    expectBehaviour(list(visible), 'nothing');
  });

  test('an LFS authorization to write ends when the user may only read', knownDefect('BUG-026', 'the object is stored'), async ({ as, created, sshAs, vault }) => {
    const headers = await lfsAuthorization(sshAs('bob'), vault.repo, 'upload');
    await permit(as.alice, vault.repo, 'bob', 'read');
    await expect(lfsAuthorization(sshAs('bob'), vault.repo, 'upload'), 'a new authorization is refused').rejects.toThrow(/not authorized|no "(read|write)" permission/);
    const content = Buffer.from(unique('object'));
    const { oid } = lfsPointer(content);
    await new Api().raw('PUT', `/${vault.repo}.git/info/lfs/objects/${oid}/${content.length}`, content, headers);
    const owner = Api.withPassword('alice', created.tokens.alice);
    expect((await owner.raw('GET', `/${vault.repo}.git/info/lfs/objects/${vault.lfs.oid}`)).status, 'the owner can read objects').toBe(200);
    const stored = (await owner.raw('GET', `/${vault.repo}.git/info/lfs/objects/${oid}`)).status === 200;
    expectBehaviour(stored ? 'the object is stored' : 'the upload is refused', 'the upload is refused');
  });
});

test.describe('BUG-027', { tag: ['@SEC-002', '@SEC-009'] }, () => {
  const missing = 'alice/uv-does-not-exist';
  /** The answers for a private and for a missing repository, without the name. */
  const compare = async (repo: string, run: (repo: string) => Promise<{ stderr: string }>) => {
    const text = async (name: string) => (await run(name)).stderr.replaceAll(name, '{repo}');
    return (await text(repo)) === (await text(missing)) ? 'the same answer' : 'different answers';
  };

  for (const action of ['read', 'push'] as const) {
    test(`SSH gives the same answer for a private and a missing repository, ${action}`, knownDefect('BUG-027', 'different answers'), async ({ sshAs, sharedVault: vault }) => {
      const copy = await WorkingCopy.init(sshAs('dave'));
      await copy.commit('dave', 'Any', { 'a.txt': 'a' });
      const observed = await compare(vault.repo, (repo) => (action === 'read' ? git(['ls-remote', sshUrl(repo)], sshAs('dave')) : copy.tryPush(sshUrl(repo), 'HEAD:main')));
      copy.remove();
      expectBehaviour(observed, 'the same answer');
    });
  }

  test('HTTP gives the same answer for a push to a private and a missing repository', knownDefect('BUG-027', 'different answers'), async ({ http, sharedVault: vault }) => {
    const copy = await WorkingCopy.init();
    await copy.commit('dave', 'Any', { 'a.txt': 'a' });
    const observed = await compare(vault.repo, (repo) => copy.tryPush(http('outsider', repo), 'HEAD:main'));
    copy.remove();
    expectBehaviour(observed, 'the same answer');
  });

  test('an anonymous push does not reveal an archived private repository', knownDefect('BUG-027', 'archived repository: 403, missing repository: 401'), async ({ as, vault }) => {
    await as.alice.ok('PATCH', `/repos/${vault.repo}`, { archived: true });
    const status = async (repo: string) => (await new Api().raw('GET', `/${repo}.git/info/refs?service=git-receive-pack`)).status;
    expectBehaviour(`archived repository: ${await status(vault.repo)}, missing repository: ${await status(missing)}`, 'archived repository: 401, missing repository: 401');
  });

  test('a token for public repositories does not reveal a private one', knownDefect('BUG-027', 'private repository: 403, missing repository: 500'), async ({ sharedVault: vault }) => {
    const api = Api.withPassword('dave', (await newToken('dave', ['public-only', 'read:repository'])).sha1);
    const status = async (repo: string) => (await api.raw('GET', `/${repo}.git/info/refs?service=git-upload-pack`)).status;
    const [actual, expected] = [await status(vault.repo), await status(missing)];
    expectBehaviour(actual === expected ? 'the same answer' : `private repository: ${actual}, missing repository: ${expected}`, 'the same answer');
  });
});

test('the old address of a renamed private repository does not reveal the new name', {
  ...knownDefect('BUG-028', 'page, API, Git'), tag: ['@SEC-002', '@SEC-009'],
}, async ({ as, vault }) => {
  const secret = unique('confidential-project');
  await as.alice.ok('PATCH', `/repos/${vault.repo}`, { name: secret });
  const anonymous = new WebSession();
  const revealed = [];
  for (const [name, path] of [['page', `/${vault.repo}`], ['API', `/api/v1/repos/${vault.repo}`], ['Git', `/${vault.repo}.git/info/refs?service=git-upload-pack`]]) {
    if ((await anonymous.get(path)).headers.get('location')?.includes(secret)) revealed.push(name);
  }
  expect((await anonymous.get(`/alice/${secret}`)).status, 'the new address is refused').toBe(404);
  expectBehaviour(list(revealed), 'nothing');
});

test.describe('BUG-029', { tag: ['@SEC-006', '@SEC-009'] }, () => {
  test('a removed user does not see later changes of titles and descriptions', knownDefect('BUG-029', 'title in notifications, description in stars, description in the own fork'), async ({ as, fork, session, vault }) => {
    const path = `/repos/${vault.repo}`;
    const own = await fork('bob', vault.repo);
    await as.bob.ok('PUT', `/user/starred/${vault.repo}`);
    await as.alice.ok('POST', `${path}/issues/${vault.issue}/comments`, { body: '@bob please look' });
    await waitFor('bob is notified', async () => JSON.stringify((await as.bob.get('/notifications')).body).includes(vault.name));
    await remove(as.alice, vault.repo, 'bob');
    const [title, description] = [unique('new-title'), unique('new-description')];
    await as.alice.ok('PATCH', `${path}/issues/${vault.issue}`, { title });
    await as.alice.ok('PATCH', path, { description });
    const visible = [];
    if (JSON.stringify((await as.bob.get('/notifications')).body).includes(title) || (await (await session.bob.get('/notifications')).text()).includes(title)) visible.push('title in notifications');
    if (JSON.stringify((await as.bob.get('/user/starred')).body).includes(description)) visible.push('description in stars');
    if (JSON.stringify((await as.bob.get(`/repos/${own}`)).body).includes(description)) visible.push('description in the own fork');
    expectBehaviour(list(visible), 'nothing');
  });

  test('a watcher does not see new issues after the repository became private', knownDefect('BUG-029', 'title of the new issue'), async ({ as, publicRepository, session }) => {
    const repo = await publicRepository();
    await as.dave.ok('PUT', `/repos/${repo}/subscription`);
    await as.alice.ok('PATCH', `/repos/${repo}`, { private: true });
    const title = unique('confidential-title');
    await as.alice.ok('POST', `/repos/${repo}/issues`, { title, body: '@dave' });
    await pause(2);
    expect((await as.dave.get(`/repos/${repo}/issues`)).status, 'direct access is refused').toBe(404);
    expectBehaviour((await (await session.dave.get('/notifications/subscriptions')).text()).includes(title) ? 'title of the new issue' : 'nothing', 'nothing');
  });
});

test('a token for public repositories only does not list private ones', {
  ...knownDefect('BUG-030', '/user/repos, /repositories/{id}, /user/starred, /user/subscriptions'), tag: ['@SEC-008B', '@SEC-009'],
}, async ({ as, vault }) => {
  await as.bob.ok('PUT', `/user/starred/${vault.repo}`);
  await as.bob.ok('PUT', `/repos/${vault.repo}/subscription`);
  const api = Api.withToken((await newToken('bob', ['public-only', 'read:repository', 'read:user'])).sha1);
  expect((await api.get(`/repos/${vault.repo}`)).status, 'direct access is refused').toBeGreaterThan(400);
  const visible = [];
  for (const [name, path] of [['/user/repos', '/user/repos?limit=50'], ['/repositories/{id}', `/repositories/${vault.id}`], ['/user/starred', '/user/starred?limit=50'], ['/user/subscriptions', '/user/subscriptions?limit=50']]) {
    if (JSON.stringify((await api.get(path)).body).includes(vault.marker)) visible.push(name);
  }
  expectBehaviour(list(visible), 'nothing');
});

test('the public search for topics does not contain a topic of a private repository', {
  ...knownDefect('BUG-031', 'the topic is listed for everybody'), tag: ['@SEC-002', '@SEC-009'],
}, async ({ as, vault }) => {
  const topic = unique('confidential');
  await as.alice.ok('PUT', `/repos/${vault.repo}/topics`, { topics: [topic] });
  const { body } = await new Api().get(`/topics/search?q=${topic}`);
  expect(Array.isArray(body.topics)).toBe(true);
  expectBehaviour(body.topics.length ? 'the topic is listed for everybody' : 'the topic is not listed', 'the topic is not listed');
});
