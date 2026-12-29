import http from 'node:http';
import { randomBytes } from 'node:crypto';
import type { User } from '../../seed/accounts.ts';
import { config } from '../../environment/config.ts';
import { base64 } from '../../support/fixtures.ts';
import { git, httpUrl, sshUrl } from '../../support/git.ts';
import { expect, pause, permit, remove, test, unchanged, unique, WorkingCopy, writeFile } from '../../support/security.ts';

/** What a user can do right now with a session, a token and an SSH key that existed before the change. */
interface Access { page: boolean; settings: boolean; api: string; read: boolean; write: boolean; http: boolean; ssh: boolean }
const NONE: Access = { page: false, settings: false, api: 'none', read: false, write: false, http: false, ssh: false };
const READ: Access = { page: true, settings: false, api: 'pull', read: true, write: false, http: true, ssh: true };
const WRITE: Access = { ...READ, api: 'pull push', write: true };
const ADMIN: Access = { ...WRITE, api: 'pull push admin', settings: true };

const lifecycle = test.extend<{ access: (user: User, repo: string) => Promise<Access> }>({
  access: async ({ as, created, session, sshAs }, use) => {
    await use(async (user, repo) => {
      const ok = async (response: Promise<Response>) => (await response).status === 200;
      const { body } = await as[user].get(`/repos/${repo}`);
      return {
        page: await ok(session[user].get(`/${repo}`)),
        settings: await ok(session[user].get(`/${repo}/settings`)),
        api: ['pull', 'push', 'admin'].filter((name) => body?.permissions?.[name]).join(' ') || 'none',
        read: (await as[user].get(`/repos/${repo}/contents/README.md`)).status === 200,
        write: (await as[user].send('POST', `/repos/${repo}/contents/${unique('check')}.txt`, { branch: 'main', message: 'Check', content: base64('text') })).status === 201,
        http: (await git(['ls-remote', httpUrl(user, created.tokens[user], repo)])).code === 0,
        ssh: (await git(['ls-remote', sshUrl(repo)], sshAs(user))).code === 0,
      };
    });
  },
});

lifecycle.describe('Direct collaborators', { tag: ['@SEC-005', '@SEC-006'] }, () => {
  lifecycle('LIFE-01 every change applies to the next request, in the same session', async ({ access, as, newVault }) => {
    const { repo } = await newVault('life');
    // No sign-out and no waiting between the steps. The session is the same from the first to the last one.
    const steps: ['read' | 'write' | 'admin' | undefined, Access][] = [
      [undefined, NONE], ['admin', ADMIN], ['write', WRITE], ['read', READ], [undefined, NONE], ['write', WRITE], [undefined, NONE], ['read', READ], ['admin', ADMIN], ['read', READ], [undefined, NONE],
    ];
    for (const [index, [permission, expected]] of steps.entries()) {
      if (permission) await permit(as.alice, repo, 'dave', permission);
      else if (index > 0) await remove(as.alice, repo, 'dave');
      expect(await access('dave', repo), `step ${index + 1}: ${permission ?? 'no access'}`).toEqual(expected);
    }
  });

  lifecycle('LIFE-02 a page that is still open cannot save after a reduction', async ({ as, page, signIn, vault }) => {
    await signIn(page, 'wendy', `/${vault.repo}/settings`);
    await page.locator('input[name=description], textarea[name=description]').first().fill('Changed too late');
    await permit(as.alice, vault.repo, 'wendy', 'read');
    await unchanged(async () => {
      const answer = page.waitForResponse((response) => response.request().method() === 'POST');
      await page.locator('form').filter({ has: page.locator('[name=description]') }).getByRole('button', { name: 'Update Settings' }).click();
      expect((await answer).status()).toBe(404);
    });
    expect((await as.alice.ok('GET', `/repos/${vault.repo}`)).description).toBe(vault.marker);
    // Still signed in, and the remaining permission works.
    await page.goto(`/${vault.repo}`);
    await expect(page.getByText(vault.marker).first()).toBeVisible();
  });

  lifecycle('LIFE-03 a removed user loses all content in the open browser', async ({ as, page, signIn, vault }) => {
    const pages = ['', '/src/branch/main/secret.txt', `/issues/${vault.issue}`, `/pulls/${vault.pull}`, '/releases', '/wiki/Home'];
    await signIn(page, 'carol', `/${vault.repo}`);
    for (const path of pages) expect((await page.goto(`/${vault.repo}${path}`))?.status(), path).toBe(200);
    await remove(as.alice, vault.repo, 'carol');
    for (const path of [...pages, '/raw/branch/main/secret.txt', '/archive/main.zip', '/releases/download/v1/secret.txt']) {
      const response = await page.request.get(`/${vault.repo}${path}`, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
      expect(await response.text(), path).not.toContain(vault.marker);
    }
    expect((await page.request.get(`/attachments/${vault.attachment.uuid}`)).status()).toBe(404);
    await page.goto(`/${vault.repo}`);
    await expect(page.locator('body')).toContainText('404 Not Found');
  });

  lifecycle('LIFE-04 a removed user gets no mail about the repository any more', async ({ as, mail, vault }) => {
    const path = `/repos/${vault.repo}`;
    await as.bob.ok('PUT', `${path}/subscription`);
    const first = unique('before');
    await as.alice.ok('POST', `${path}/issues`, { title: first });
    await mail.waitForMail('while bob has access', (m) => m.data.includes(first) && m.recipients.includes('bob@example.test'));
    await remove(as.alice, vault.repo, 'bob');
    const second = unique('after');
    await as.alice.ok('POST', `${path}/issues`, { title: second, body: '@bob please look' });
    // carol still gets a mail when she is mentioned, so the mails of this step have been sent.
    const third = unique('control');
    await as.alice.ok('POST', `${path}/issues`, { title: third, body: '@carol please look' });
    await mail.waitForMail('control', (m) => m.data.includes(third) && m.recipients.includes('carol@example.test'));
    expect(mail.mails.filter((m) => m.data.includes(second) && m.recipients.includes('bob@example.test'))).toEqual([]);
  });
});

lifecycle.describe('Teams of an organization', { tag: ['@SEC-005', '@SEC-006'] }, () => {
  lifecycle('TEAM-01 the highest permission counts, and every removal applies at once', async ({ access, as }) => {
    const alice = as.alice;
    const repo = `acme/${unique('team')}`;
    await alice.ok('POST', '/orgs/acme/repos', { name: repo.split('/')[1], private: true, auto_init: true, default_branch: 'main' });
    const team = async (permission: string) => (await alice.ok('POST', '/orgs/acme/teams', { name: unique(permission), permission, units: ['repo.code', 'repo.issues', 'repo.pulls', 'repo.releases'], includes_all_repositories: false })).id as number;
    const [readers, writers, admins] = [await team('read'), await team('write'), await team('admin')];
    for (const id of [readers, writers, admins]) await alice.ok('PUT', `/teams/${id}/repos/${repo}`);
    const join = (id: number) => alice.ok('PUT', `/teams/${id}/members/dave`);
    const leave = (id: number) => alice.ok('DELETE', `/teams/${id}/members/dave`);
    const check = async (step: string, expected: Access) => expect(await access('dave', repo), step).toEqual(expected);

    await check('no team', NONE);
    await join(readers); await check('member of the readers', READ);
    await join(writers); await check('also a writer', WRITE);
    await join(admins); await check('also an administrator', ADMIN);
    await leave(admins); await check('administrator removed', WRITE);
    await leave(writers); await check('writer removed', READ);
    await permit(alice, repo, 'dave', 'write'); await check('also a direct collaborator with write', WRITE);
    await leave(readers); await check('left all teams, direct permission stays', WRITE);
    await remove(alice, repo, 'dave'); await check('direct permission removed', NONE);

    await join(writers); await check('writer again', WRITE);
    await alice.ok('DELETE', `/teams/${writers}/repos/${repo}`); await check('repository taken from the team', NONE);
    await alice.ok('PUT', `/teams/${writers}/repos/${repo}`); await check('repository given back', WRITE);
    await alice.ok('PATCH', `/teams/${writers}`, { name: unique('changed'), permission: 'read', units: ['repo.code'] }); await check('team reduced to read', READ);
    await alice.ok('DELETE', '/orgs/acme/members/dave'); await check('removed from the organization', NONE);
    expect((await alice.get('/orgs/acme/members/dave')).status).toBe(404);
  });

  lifecycle('TEAM-02 a deleted team gives no access', async ({ access, as }) => {
    const repo = `acme/${unique('team')}`;
    await as.alice.ok('POST', '/orgs/acme/repos', { name: repo.split('/')[1], private: true, auto_init: true, default_branch: 'main' });
    const { id } = await as.alice.ok('POST', '/orgs/acme/teams', { name: unique('all'), permission: 'write', units: ['repo.code'], includes_all_repositories: true });
    await as.alice.ok('PUT', `/teams/${id}/members/dave`);
    expect(await access('dave', repo), 'inherited from a team with all repositories').toEqual(WRITE);
    await as.alice.ok('DELETE', `/teams/${id}`);
    expect(await access('dave', repo)).toEqual(NONE);
  });
});

/** Assessed separately from new requests (decision of 2026-12-29). See docs/security/RISK-ASSESSMENT.md. */
lifecycle.describe('Operations in progress', { tag: '@SEC-005' }, () => {
  lifecycle('RUN-01 a push that started before the reduction is refused at the end', async ({ as, http: address, sshAs, vault }) => {
    for (const [name, url, env] of [['HTTP', address('writer', vault.repo), {}], ['SSH', sshUrl(vault.repo), sshAs('bob')]] as const) {
      await permit(as.alice, vault.repo, 'bob', 'write');
      const copy = await WorkingCopy.clone(url, env);
      await copy.commit('bob', 'Too late', { 'late.txt': 'text' });
      copy.hook('pre-push', 'sleep 4'); // Git is already connected and waits before it sends the commit
      const push = copy.tryPush(url, `HEAD:refs/heads/late-${name}`);
      await pause(2);
      await permit(as.alice, vault.repo, 'bob', 'read');
      const result = await push;
      copy.remove();
      expect(result.code, name).not.toBe(0);
      expect(result.stderr, name).toContain('User permission denied for writing');
      expect((await as.alice.get(`/repos/${vault.repo}/branches/late-${name}`)).status, name).toBe(404);
    }
  });

  lifecycle('RUN-02 a running download is completed, the next one is refused', async ({ as, created, vault }) => {
    const size = 40_000_000;
    const alice = httpUrl('alice', created.tokens.alice, vault.repo);
    const copy = await WorkingCopy.clone(alice);
    await copy.commit('alice', 'Large file', { 'large.bin': randomBytes(size) });
    await copy.push(alice, 'main');
    copy.remove();
    const path = `/${vault.repo}/raw/branch/main/large.bin`;
    const received = await new Promise<number>((resolve, reject) => {
      http.get({ host: 'localhost', port: config.httpPort, path, headers: { Authorization: `token ${created.tokens.bob}` } }, (response) => {
        let bytes = 0;
        response.once('data', () => {
          response.pause();
          remove(as.alice, vault.repo, 'bob').then(() => response.resume(), reject);
        });
        response.on('data', (chunk: Buffer) => { bytes += chunk.length; });
        response.on('end', () => resolve(bytes));
        response.on('error', reject);
      }).on('error', reject);
    });
    expect((await as.bob.raw('GET', path)).status).toBe(404);
    expect(received, 'documented behaviour, RISK-14').toBe(size);
  });
});

/** Known behaviour that is not a defect. If a test fails, the risk assessment is outdated. */
lifecycle.describe('What remains after a removal', { tag: '@SEC-006' }, () => {
  const fork = async (as: any, user: User, repo: string) => {
    const copy = await as[user].ok('POST', `/repos/${repo}/forks`, { name: unique('fork') });
    await pause(1);
    return copy.full_name as string;
  };

  lifecycle('KEEP-01 the own private fork keeps the old content, nobody else can see it (RISK-10)', async ({ as, vault }) => {
    const own = await fork(as, 'carol', vault.repo);
    await remove(as.alice, vault.repo, 'carol');
    expect((await as.carol.get(`/repos/${vault.repo}`)).status, 'carol has lost the access').toBe(404);
    await writeFile(as.alice, vault.repo, 'later.txt', 'new content');
    expect((await as.carol.get(`/repos/${own}/raw/secret.txt`)).body).toBe(vault.marker);
    expect((await as.carol.get(`/repos/${own}/raw/later.txt`)).status).toBe(404);
    expect((await as.carol.get(`/repos/${own}`)).body.private).toBe(true);
    expect((await as.dave.get(`/repos/${own}`)).status).toBe(404);
    // The owner of the original cannot see or delete it either.
    expect((await as.alice.get(`/repos/${own}`)).status).toBe(404);
  });

  lifecycle('KEEP-02 pushes to the fork still update an open pull request (RISK-11)', async ({ as, vault }) => {
    const own = await fork(as, 'carol', vault.repo);
    await writeFile(as.carol, own, 'proposal.txt', 'first');
    const { number } = await as.carol.ok('POST', `/repos/${vault.repo}/pulls`, { head: 'carol:main', base: 'main', title: 'Proposal' });
    await remove(as.alice, vault.repo, 'carol');
    const main = (await as.alice.ok('GET', `/repos/${vault.repo}/branches/main`)).commit.id;
    const { commit } = await writeFile(as.carol, own, 'after-removal.txt', 'second');
    await expect.poll(async () => (await as.alice.ok('GET', `/repos/${vault.repo}/pulls/${number}`)).head.sha, { timeout: 15_000 }).toBe(commit.sha);
    // Only the proposal changes. The branch does not, and carol cannot open the pull request.
    expect((await as.alice.ok('GET', `/repos/${vault.repo}/branches/main`)).commit.id).toBe(main);
    expect((await as.carol.get(`/repos/${vault.repo}/pulls/${number}`)).status).toBe(404);
  });

  lifecycle('KEEP-03 deploy keys and webhooks of a former administrator stay active (RISK-12)', async ({ as, newKey, vault, webhooks }) => {
    const key = await newKey();
    await as.wendy.ok('POST', `/repos/${vault.repo}/keys`, { title: 'left behind', key: key.publicKey, read_only: false });
    const path = `/${unique('hook')}`;
    await as.wendy.ok('POST', `/repos/${vault.repo}/hooks`, { type: 'gitea', active: true, events: ['push'], config: { url: `http://host.docker.internal:${config.webhookPort}${path}`, content_type: 'json' } });
    await remove(as.alice, vault.repo, 'wendy');
    expect((await as.wendy.get(`/repos/${vault.repo}`)).status, 'wendy has lost the access').toBe(404);

    const copy = await WorkingCopy.clone(sshUrl(vault.repo), key.env);
    await copy.commit('wendy', 'After the removal', { 'deploy-key.txt': 'text' });
    const push = await copy.tryPush(sshUrl(vault.repo), 'HEAD:main');
    copy.remove();
    expect(push.code, 'the deploy key can still push').toBe(0);
    await expect.poll(() => webhooks.deliveries.some((delivery) => delivery.body.includes('After the removal')), { timeout: 15_000 }).toBe(true);
    // The owner can find both.
    expect((await as.alice.ok('GET', `/repos/${vault.repo}/keys`)).map((entry: any) => entry.title)).toContain('left behind');
  });
});
