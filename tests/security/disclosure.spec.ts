import { Api } from '../../support/api.ts';
import { answer, expect, newToken, test, unique, WebSession } from '../../support/security.ts';

/** Users without access must not notice that a private repository exists (decision of 2026-12-29). */
test.describe('Traces of a private repository', { tag: ['@SEC-002', '@SEC-009'] }, () => {
  const pages = (commit: string) => ['', '/issues', '/issues/1', '/issues/new', '/pulls', '/src/branch/main', '/src/branch/main/secret.txt', '/raw/branch/main/secret.txt', '/media/branch/main/secret.txt',
    '/blame/branch/main/secret.txt', '/commits/branch/main', `/commit/${commit}`, `/commit/${commit}.patch`, '/archive/main.zip', '/releases', '/releases/download/v1/secret.txt', '/wiki', '/wiki/raw/Home.md',
    '/activity', '/settings', '/settings/collaboration', '/compare/main...change', '/graph', '/branches', '/tags', '/packages', '/projects', '/actions', '/stars', '/watchers', '/forks', '/fork',
    '/milestones', '/labels', '.rss', '.atom', '/rss/branch/main', '?go-get=1', '/actions/workflows/build.yml/badge.svg'];

  for (const user of [undefined, 'dave'] as const) {
    test(`DIS-01 ${user ?? 'anonymous'}: pages answer as if the repository did not exist`, async ({ session, sharedVault: vault }) => {
      const web = user ? session[user] : new WebSession();
      const missing = 'alice/uv-does-not-exist';
      const different: string[] = [];
      for (const page of pages(vault.commit)) {
        const actual = await answer(await web.get(`/${vault.repo}${page}`), vault.repo);
        if (actual !== await answer(await web.get(`/${missing}${page}`), missing) || actual.includes(vault.marker)) different.push(page);
      }
      expect(different).toEqual([]);
      // The comparison is worth something: with access, the same pages have content.
      expect(await (await session.carol.get(`/${vault.repo}`)).text()).toContain(vault.marker);
    });

    test(`DIS-02 ${user ?? 'anonymous'}: no list, search or feed mentions it`, async ({ as, session, sharedVault: vault }) => {
      const web = user ? session[user] : new WebSession();
      const api = user ? as[user] : new Api();
      const lists = ['/explore/repos', `/explore/repos?q=${vault.name}`, '/explore/repos/sitemap-1.xml', '/alice', '/alice?tab=activity', '/alice?tab=stars', '/alice.rss', '/alice.atom', '/carol', '/carol?tab=stars', '/carol.rss',
        ...(user ? ['/', '/issues?type=all', '/pulls?type=all', '/milestones', '/notifications', `/issues/search?q=${vault.marker}`] : [])];
      const apiLists = [`/repos/search?q=${vault.name}`, `/repos/issues/search?state=all&q=${vault.marker}`, '/users/alice/repos', '/users/alice/activities/feeds', '/users/carol/starred', '/users/carol/subscriptions', '/users/carol/activities/feeds'];
      await as.carol.ok('PUT', `/user/starred/${vault.repo}`);
      const found: string[] = [];
      const check = async (name: string, response: Response) => { if (new RegExp(`${vault.name}(?!\\d)`).test((await response.text()).replaceAll(`q=${vault.name}`, '').replaceAll(`value="${vault.name}"`, '').replaceAll(`q=${vault.marker}`, '').replace(/redirect_to=[^"]*/g, ''))) found.push(name); };
      for (const list of lists) await check(list, await web.get(list));
      for (const list of apiLists) await check(`API ${list}`, await api.raw('GET', `/api/v1${list}`));
      expect(found).toEqual([]);
      // Control: carol finds it with the same search.
      expect(await (await session.carol.get(`/explore/repos?q=${vault.name}`)).text()).toContain(`/${vault.repo}`);
    });
  }

  test('DIS-03 a public repository that becomes private is closed at once', { tag: '@SEC-005' }, async ({ as, session }) => {
    const repo = `alice/${unique('public')}`;
    await as.alice.ok('POST', '/user/repos', { name: repo.split('/')[1], private: false, auto_init: true, default_branch: 'main' });
    const token = Api.withToken((await newToken('dave', ['read:repository'])).sha1);
    const status = async () => Promise.all([new WebSession().get(`/${repo}`), session.dave.get(`/${repo}`), new Api().raw('GET', `/api/v1/repos/${repo}`), token.raw('GET', `/api/v1/repos/${repo}/contents/README.md`)].map(async (r) => (await r).status));
    expect(await status()).toEqual([200, 200, 200, 200]);
    await as.alice.ok('PATCH', `/repos/${repo}`, { private: true });
    expect(await status()).toEqual([404, 404, 404, 404]);
  });
});
