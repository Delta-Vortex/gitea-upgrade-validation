import { PASSWORD } from '../../seed/accounts.ts';
import { Api } from '../../support/api.ts';
import { git, httpUrl, sshUrl } from '../../support/git.ts';
import { base64 } from '../../support/fixtures.ts';
import { authorizeOAuth, expect, newToken, test, unchanged, unique } from '../../support/security.ts';

test.describe('Revocation', { tag: '@SEC-007' }, () => {
  test('TOK-01 a deleted token is refused everywhere, other tokens keep working', async ({ as, vault }) => {
    const { id, sha1 } = await newToken('bob', ['all']);
    const token = Api.withToken(sha1);
    const basic = Api.withPassword('bob', sha1);
    const use = async () => ({
      header: (await token.get(`/repos/${vault.repo}`)).status,
      basic: (await basic.get(`/repos/${vault.repo}`)).status,
      address: (await new Api().get(`/repos/${vault.repo}?token=${sha1}`)).status,
      file: (await token.raw('GET', `/${vault.repo}/raw/branch/main/secret.txt`)).status,
      archive: (await token.raw('GET', `/${vault.repo}/archive/main.zip`)).status,
      feed: (await basic.raw('GET', `/${vault.repo}.rss`)).status,
      git: (await git(['ls-remote', httpUrl('bob', sha1, vault.repo)])).code,
      publicRepository: (await token.get('/repos/alice/public-app')).status,
    });
    // Used before, so that Gitea has the token in its cache.
    expect(await use()).toEqual({ header: 200, basic: 200, address: 200, file: 200, archive: 200, feed: 200, git: 0, publicRepository: 200 });
    await Api.withPassword('bob', PASSWORD).ok('DELETE', `/users/bob/tokens/${id}`);
    expect(await use()).toEqual({ header: 401, basic: 401, address: 401, file: 401, archive: 401, feed: 401, git: 128, publicRepository: 401 });
    expect((await as.bob.get(`/repos/${vault.repo}`)).status).toBe(200);
    await unchanged(() => token.send('POST', `/repos/${vault.repo}/issues`, { title: 'Too late' }));
  });

  test('TOK-02 a revoked OAuth authorization ends the access and refresh tokens', async ({ as, session, vault }) => {
    const { grant, accessToken, refresh } = await authorizeOAuth(as.alice, session.bob, 'read:repository');
    const api = new Api(`Bearer ${accessToken}`);
    expect((await api.get(`/repos/${vault.repo}`)).status).toBe(200);
    expect((await session.bob.post(`/user/settings/applications/oauth2/${grant.application}/revoke/${grant.id}`)).status).toBe(200);
    expect((await api.get(`/repos/${vault.repo}`)).status).toBe(401);
    expect((await refresh()).status).toBe(400);
  });

  test('TOK-03 a deleted SSH key is refused', async ({ as, newKey, vault }) => {
    const key = await newKey();
    const { id } = await as.bob.ok('POST', '/user/keys', { title: unique('key'), key: key.publicKey });
    expect((await git(['ls-remote', sshUrl(vault.repo)], key.env)).code).toBe(0);
    await as.bob.ok('DELETE', `/user/keys/${id}`);
    expect((await git(['ls-remote', sshUrl(vault.repo)], key.env)).code).not.toBe(0);
  });

  test('TOK-04 nobody can list, create or delete the tokens of another user', { tag: '@SEC-009' }, async ({ as }) => {
    const { id, sha1 } = await newToken('bob', ['read:user']);
    const dave = Api.withPassword('dave', PASSWORD);
    await unchanged(async () => {
      expect((await dave.get('/users/bob/tokens')).status).toBe(403);
      expect((await dave.send('POST', '/users/bob/tokens', { name: unique('token'), scopes: ['all'] })).status).toBe(403);
      expect((await dave.send('DELETE', `/users/bob/tokens/${id}`)).status).toBe(403);
      // A stolen token cannot create another one: this needs the password.
      expect((await as.bob.send('POST', '/users/bob/tokens', { name: unique('token'), scopes: ['all'] })).status).toBe(401);
    });
    expect((await Api.withToken(sha1).get('/user')).status).toBe(200);
  });
});

test.describe('Scopes', () => {
  /** What a token can do through the API: read, write a file, read the webhooks, list all users. */
  const probe = async (token: string, repo: string) => {
    const api = Api.withToken(token);
    return [
      (await api.get(`/repos/${repo}`)).status,
      (await api.send('POST', `/repos/${repo}/contents/${unique('scope')}.txt`, { branch: 'main', message: 'Scope', content: base64('text') })).status,
      (await api.get(`/repos/${repo}/hooks`)).status,
      (await api.get('/admin/users')).status,
    ];
  };

  test('SCOPE-01 the widest token gives a user no more than the own permissions', { tag: '@SEC-008A' }, async ({ vault }) => {
    const all = async (user: 'dave' | 'carol' | 'bob' | 'wendy') => probe((await newToken(user, ['all'])).sha1, vault.repo);
    expect(await all('dave')).toEqual([404, 404, 404, 403]);
    expect(await all('carol')).toEqual([200, 403, 403, 403]);
    expect(await all('bob')).toEqual([200, 201, 403, 403]);
    expect(await all('wendy')).toEqual([200, 201, 200, 403]);
    const admin = await probe((await newToken('dave', ['write:admin', 'write:repository'])).sha1, vault.repo);
    expect(admin, 'a scope for administration without being an administrator').toEqual([404, 404, 404, 403]);
  });

  test('SCOPE-02 a token follows a later reduction of the permissions', { tag: ['@SEC-008A', '@SEC-005'] }, async ({ as, vault }) => {
    const { sha1 } = await newToken('bob', ['write:repository']);
    expect((await probe(sha1, vault.repo)).slice(0, 2)).toEqual([200, 201]);
    await as.alice.ok('PUT', `/repos/${vault.repo}/collaborators/bob`, { permission: 'read' });
    expect((await probe(sha1, vault.repo)).slice(0, 2)).toEqual([200, 403]);
    await as.alice.ok('DELETE', `/repos/${vault.repo}/collaborators/bob`);
    expect((await probe(sha1, vault.repo)).slice(0, 2)).toEqual([404, 404]);
  });

  test('SCOPE-03 the API limits a token to its scopes', { tag: '@SEC-008B' }, async ({ vault }) => {
    const scoped = async (...scopes: string[]) => probe((await newToken('alice', scopes)).sha1, vault.repo);
    expect(await scoped('read:user')).toEqual([403, 403, 403, 403]);
    expect(await scoped('read:repository')).toEqual([200, 403, 200, 403]);
    expect(await scoped('write:repository')).toEqual([200, 201, 200, 403]);
    expect(await scoped('public-only', 'write:repository')).toEqual([403, 403, 403, 403]);
  });

  test('SCOPE-04 only an administrator can act as another user', { tag: ['@SEC-008A', '@SEC-009'] }, async ({ as, vault }) => {
    await unchanged(async () => {
      for (const user of ['dave', 'carol', 'bob', 'wendy'] as const) expect((await as[user].get(`/repos/${vault.repo}?sudo=alice`)).status, user).toBe(403);
    });
  });

  test('SCOPE-05 Git with user name and token respects the scopes', { tag: '@SEC-008B' }, async ({ vault }) => {
    const service = async (name: string, ...scopes: string[]) => (await Api.withPassword('bob', (await newToken('bob', scopes)).sha1).raw('GET', `/${vault.repo}.git/info/refs?service=git-${name}-pack`)).status;
    expect(await service('upload', 'read:user')).toBe(403);
    expect(await service('upload', 'read:repository')).toBe(200);
    expect(await service('receive', 'read:repository')).toBe(403);
    expect(await service('receive', 'write:repository')).toBe(200);
  });
});
