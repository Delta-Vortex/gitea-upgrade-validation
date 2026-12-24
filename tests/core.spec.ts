import { createHmac, randomUUID } from 'node:crypto';
import { versionAt } from '../environment/config.ts';
import { PASSWORD, type User } from '../seed/accounts.ts';
import { lfsDownload, lfsPointer, lfsUpload } from '../seed/lfs.ts';
import { LFS_CONTENT, RELEASE_ASSET } from '../seed/seed.ts';
import { Api, upload } from '../support/api.ts';
import { base64, expect, remote, ssh, test } from '../support/fixtures.ts';
import { git, remoteRefs, sshUrl, WorkingCopy } from '../support/git.ts';
import { waitFor } from '../support/process.ts';
import { WebSession } from '../support/web-session.ts';

/** The same tests on every stage. New data goes into repositories of their own, the old data is only read. */

test.describe('Login and access', () => {
  test('CORE-01 every user can log in with the old password, a wrong one is refused', async () => {
    for (const user of ['root', 'alice', 'bob', 'carol', 'wendy', 'dave']) {
      const session = await WebSession.login(user, PASSWORD);
      expect((await session.get('/user/settings')).status, user).toBe(200);
    }
    await expect(WebSession.login('alice', 'wrong password')).rejects.toThrow('Login of alice answered 200');
  });

  test('CORE-02 old tokens keep their scope, an invalid token is refused', async ({ created }) => {
    const readOnly = Api.withToken(created.readOnlyToken);
    expect((await readOnly.get('/repos/alice/private-lib')).status).toBe(200);
    expect((await readOnly.send('POST', '/repos/alice/private-lib/labels', { name: 'x', color: '#000000' })).status).toBe(403);
    expect((await Api.withToken('0'.repeat(40)).get('/user')).status).toBe(401);
  });

  // [repository, code, wiki, may push]
  const access: Record<User | 'anonymous', [string, number, number, boolean][]> = {
    root: [['alice/private-lib', 200, 404, true], ['acme/service', 200, 200, true], ['acme/archive', 200, 404, true]],
    alice: [['alice/private-lib', 200, 404, true], ['acme/service', 200, 200, true], ['acme/archive', 200, 404, true]],
    bob: [['alice/private-lib', 200, 404, false], ['acme/service', 200, 200, true], ['acme/archive', 404, 404, false]],
    carol: [['alice/private-lib', 404, 404, false], ['acme/service', 200, 404, false], ['acme/archive', 200, 404, false]],
    wendy: [['alice/private-lib', 404, 404, false], ['acme/service', 403, 200, false], ['acme/archive', 404, 404, false]],
    dave: [['alice/private-lib', 404, 404, false], ['acme/service', 404, 404, false], ['acme/archive', 404, 404, false]],
    anonymous: [['alice/private-lib', 404, 404, false], ['acme/service', 404, 404, false], ['acme/archive', 404, 404, false]],
  };
  for (const [user, expected] of Object.entries(access)) {
    test(`CORE-03 access of ${user} to private repositories`, async ({ as }) => {
      const api = user === 'anonymous' ? new Api() : as[user as User];
      const actual = [];
      for (const [repo] of expected) {
        const code = (await api.get(`/repos/${repo}/contents/README.md`)).status;
        const wiki = (await api.get(`/repos/${repo}/wiki/pages`)).status;
        actual.push([repo, code, wiki, (await api.get(`/repos/${repo}`)).body?.permissions?.push ?? false]);
      }
      expect(actual).toEqual(expected);
    });
  }

  test('CORE-04 Git enforces the same access over HTTP and SSH', async ({ created }) => {
    const http = async (user: User, repo: string) => (await git(['ls-remote', remote(created, user, repo)])).code === 0;
    expect([await http('bob', 'acme/service'), await http('carol', 'acme/service'), await http('wendy', 'acme/service'), await http('dave', 'acme/service')]).toEqual([true, true, false, false]);
    const overSsh = async (key: 'bob' | 'wendy' | 'deploy', repo: string) => (await git(['ls-remote', sshUrl(repo)], ssh(key))).code === 0;
    expect([await overSsh('bob', 'acme/service'), await overSsh('wendy', 'acme/service'), await overSsh('deploy', 'acme/service'), await overSsh('deploy', 'alice/private-lib')]).toEqual([true, false, true, false]);

    const copy = await WorkingCopy.clone(remote(created, 'carol', 'acme/service'));
    await copy.commit('carol', 'Not allowed', { 'x.txt': 'x' });
    expect((await copy.tryPush(remote(created, 'carol', 'acme/service'), 'HEAD:refs/heads/carol')).code).not.toBe(0);
    expect((await copy.tryPush(sshUrl('acme/service'), 'HEAD:refs/heads/deploy')).code).not.toBe(0);
    copy.remove();
  });

  test('CORE-05 the branch protection from before refuses a direct push', async ({ created }) => {
    const url = remote(created, 'bob', 'acme/service');
    const before = await remoteRefs(url);
    const copy = await WorkingCopy.clone(url);
    await copy.commit('bob', 'Not allowed on main', { 'direct.txt': 'x' });
    const push = await copy.tryPush(url, 'HEAD:main');
    copy.remove();
    expect(push.code).not.toBe(0);
    expect(push.stderr).toContain('protected branch');
    expect(await remoteRefs(url)).toEqual(before);
  });
});

test.describe('Repositories', () => {
  test('CORE-06 the old history can be cloned completely', async ({ created }) => {
    const copy = await WorkingCopy.clone(remote(created, 'bob', 'alice/public-app'));
    expect(await copy.git('log', '--format=%s', '--first-parent', 'origin/main')).toBe(
      ["Merge pull request 'Merged change' (#4) from feature/merged into main", 'Update README', 'Add Norwegian and Japanese files', 'Add asset with LFS', 'Initial commit'].join('\n'));
    expect(copy.read('docs/blåbær.md')).toBe('blåbær\n');
    expect(copy.read('docs/日本語.md')).toBe('日本語\n');
    expect(await copy.git('cat-file', '-t', 'v1.0.0')).toBe('tag');
    copy.remove();
  });

  test('CORE-07 an old name still leads to the renamed repository', async ({ as, created, stage }) => {
    const expected = await remoteRefs(remote(created, 'bob', 'alice/new-name'));
    expect(expected['refs/heads/main']).toMatch(/^[0-9a-f]{40}$/);
    expect(await remoteRefs(remote(created, 'bob', 'alice/old-name'))).toEqual(expected);
    // Gitea 1.24 follows old names over HTTP only. SSH is new in 1.25 (docs/BUG-REPORTS.md, observations).
    const overSsh = await git(['ls-remote', sshUrl('alice/old-name')], ssh('bob'));
    if (versionAt(stage).startsWith('1.24.')) expect(overSsh.stderr).toContain('Cannot find repository');
    else expect(overSsh.stdout).toContain(expected['refs/heads/main']);
    expect((await as.bob.get('/repos/alice/old-name')).status).toBe(301);
  });

  test('CORE-08 a new repository accepts pushes over HTTP and SSH', async ({ as, created, newRepository }) => {
    const repo = await newRepository();
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
    const copy = await WorkingCopy.clone(remote(created, 'alice', repo));
    await copy.commit('alice', 'Over HTTP', { 'http.txt': 'http\n' });
    await copy.push(remote(created, 'alice', repo), 'main');
    copy.remove();
    const second = await WorkingCopy.clone(sshUrl(repo), ssh('bob'));
    expect(second.read('http.txt')).toBe('http\n');
    const commit = await second.commit('bob', 'Over SSH', { 'ssh.txt': 'ssh\n' });
    await second.push(sshUrl(repo), 'main');
    second.remove();
    expect((await as.alice.ok('GET', `/repos/${repo}/branches/main`)).commit.id).toBe(commit);
  });

  test('CORE-09 LFS files, attachments and release files are complete', async ({ as, created, newRepository }) => {
    const { oid } = lfsPointer(LFS_CONTENT);
    const bob = Api.withPassword('bob', created.tokens.bob);
    expect((await lfsDownload(bob, 'alice/public-app', oid, LFS_CONTENT.length)).equals(LFS_CONTENT)).toBe(true);
    const [asset] = (await as.bob.ok('GET', '/repos/alice/public-app/releases/tags/v1.0.0')).assets;
    expect(await (await as.bob.raw('GET', asset.browser_download_url)).text()).toBe(RELEASE_ASSET);
    const [attachment] = await as.bob.ok('GET', '/repos/alice/public-app/issues/1/assets');
    expect(await (await as.bob.raw('GET', attachment.browser_download_url)).text()).toBe('synthetic log\n');

    const repo = await newRepository();
    const content = Buffer.from(`new object in ${repo}`);
    const alice = Api.withPassword('alice', created.tokens.alice);
    await lfsUpload(alice, repo, content);
    expect((await lfsDownload(alice, repo, lfsPointer(content).oid, content.length)).equals(content)).toBe(true);
    const release = await as.alice.ok('POST', `/repos/${repo}/releases`, { tag_name: 'v1', name: 'New release' });
    const response = await as.alice.raw('POST', `/api/v1/repos/${repo}/releases/${release.id}/assets?name=new.txt`, upload('new.txt', 'new file'));
    expect(response.status).toBe(201);
    const { browser_download_url: url } = (await response.json()) as { browser_download_url: string };
    expect(await (await as.alice.raw('GET', url)).text()).toBe('new file');
  });

  test('CORE-10 packages can be downloaded and published', async ({ as, stage }) => {
    const old = await as.alice.raw('GET', '/api/packages/alice/generic/tool/1.0.0/tool.bin');
    expect(Buffer.from(await old.arrayBuffer()).equals(LFS_CONTENT.subarray(0, 4096))).toBe(true);
    const path = `/api/packages/alice/generic/uv-${stage}/1.0.0/new.bin`;
    expect((await as.alice.raw('PUT', path, Buffer.from(stage))).status).toBe(201);
    expect(await (await as.alice.raw('GET', path)).text()).toBe(stage);
    expect((await as.alice.raw('DELETE', path)).status).toBe(204);
  });

  test('CORE-11 wiki pages can be read, added and cloned over HTTP', async ({ as, created, newRepository }) => {
    const old = await as.bob.ok('GET', `/repos/alice/public-app/wiki/page/${encodeURIComponent('Übersicht and more')}`);
    expect(Buffer.from(old.content_base64, 'base64').toString()).toBe('Page with a special name');
    const repo = await newRepository();
    await as.alice.ok('POST', `/repos/${repo}/wiki/new`, { title: 'New page', content_base64: base64('New text') });
    const copy = await WorkingCopy.clone(remote(created, 'alice', `${repo}.wiki`));
    expect(copy.read('New-page.md')).toBe('New text');
    copy.remove();
  });
});

test.describe('Collaboration', () => {
  test('CORE-12 issue: create, label, comment, close and reopen', async ({ as, newRepository }) => {
    const repo = `/repos/${await newRepository()}`;
    const label = await as.alice.ok('POST', `${repo}/labels`, { name: 'bug', color: '#ff0000' });
    const { number } = await as.alice.ok('POST', `${repo}/issues`, { title: 'New issue', labels: [label.id] });
    await as.alice.ok('POST', `${repo}/issues/${number}/comments`, { body: 'Comment' });
    await as.alice.ok('PATCH', `${repo}/issues/${number}`, { state: 'closed' });
    expect((await as.alice.ok('GET', repo)).open_issues_count).toBe(0);
    await as.alice.ok('PATCH', `${repo}/issues/${number}`, { state: 'open' });
    const issue = await as.alice.ok('GET', `${repo}/issues/${number}`);
    expect([issue.state, issue.comments, issue.labels[0].name]).toEqual(['open', 1, 'bug']);
    expect((await as.alice.ok('GET', repo)).open_issues_count).toBe(1);
  });

  test('CORE-13 pull request: review with a line comment, merge, counters', async ({ as, created, newRepository }) => {
    const name = await newRepository();
    const repo = `/repos/${name}`;
    await as.alice.ok('PUT', `${repo}/collaborators/bob`, { permission: 'write' });
    await as.bob.ok('POST', `${repo}/contents/change.txt`, { branch: 'main', new_branch: 'change', message: 'Change', content: base64('one\ntwo\n') });
    const { number } = await as.bob.ok('POST', `${repo}/pulls`, { head: 'change', base: 'main', title: 'New change' });
    expect((await as.alice.ok('GET', repo)).open_pr_counter).toBe(1);
    const review = await as.alice.ok('POST', `${repo}/pulls/${number}/reviews`, { event: 'APPROVED', body: 'Good', comments: [{ path: 'change.txt', new_position: 2, body: 'Here' }] });
    expect((await as.bob.ok('GET', `${repo}/pulls/${number}/reviews/${review.id}/comments`))[0].body).toBe('Here');
    await waitFor('the pull request is mergeable', async () => (await as.bob.ok('GET', `${repo}/pulls/${number}`)).mergeable === true);
    expect((await as.bob.send('POST', `${repo}/pulls/${number}/merge`, { Do: 'squash' })).status).toBe(200);
    expect((await as.alice.ok('GET', repo)).open_pr_counter).toBe(0);
    const copy = await WorkingCopy.clone(remote(created, 'bob', name));
    expect(copy.read('change.txt')).toBe('one\ntwo\n');
    copy.remove();
  });

  test('CORE-14 old and new issues are found by the search', async ({ as, newRepository }) => {
    const found = await as.alice.ok('GET', '/repos/issues/search?q=Locked&state=closed');
    expect(found.map((i: any) => i.title)).toContain('Locked and closed');
    const repo = await newRepository();
    await as.alice.ok('POST', `/repos/${repo}/issues`, { title: 'Pangolin sighting' });
    await waitFor('the new issue is in the index', async () => (await as.alice.ok('GET', `/repos/${repo}/issues?q=pangolin`)).length === 1);
  });
});

test.describe('Integrations', () => {
  test('CORE-15 the old webhook delivers with a valid signature', async ({ as, created, webhooks }) => {
    const [hook] = await as.alice.ok('GET', '/repos/acme/service/hooks');
    const before = webhooks.deliveries.length;
    await as.alice.ok('POST', `/repos/acme/service/hooks/${hook.id}/tests`);
    const delivery = await waitFor('the webhook is delivered', async () => webhooks.deliveries[before], 30);
    expect(delivery.headers['x-gitea-signature']).toBe(createHmac('sha256', created.hookSecret).update(delivery.body).digest('hex'));
    expect(JSON.parse(delivery.body).repository.full_name).toBe('acme/service');
  });

  test('CORE-16 a workflow runs with the old runner, and new secrets and variables', async ({ as, newRepository, runner, stage }) => {
    const name = await newRepository();
    const repo = `/repos/${name}`;
    await as.alice.ok('PATCH', repo, { has_actions: true });
    await as.alice.ok('PUT', `${repo}/actions/secrets/KEY`, { data: 'new secret' });
    // Documented breaking change: 201 instead of 204 since Gitea 1.25.
    const variable = await as.alice.send('POST', `${repo}/actions/variables/REGION`, { value: 'eu' });
    expect(variable.status).toBe(versionAt(stage).startsWith('1.24.') ? 204 : 201);
    const workflow = 'on: push\njobs:\n  only:\n    runs-on: stub\n    steps:\n      - run: echo\n';
    await as.alice.ok('POST', `${repo}/contents/.gitea/workflows/w.yml`, { branch: 'main', message: 'Workflow', content: base64(workflow) });
    const task = await runner.takeJob();
    expect(task?.secrets?.KEY).toBe('new secret');
    expect(task?.vars?.REGION).toBe('eu');
    await runner.finish(task!, ['done']);
    const { commit } = await as.alice.ok('GET', `${repo}/branches/main`);
    expect((await as.alice.ok('GET', `${repo}/commits/${commit.id}/status`)).state).toBe('success');
  });

  test('CORE-17 a secret from before can still be decrypted', async ({ as, created, runner }) => {
    // Started by hand, which does not change the code of the old repository.
    const started = await as.alice.send('POST', '/repos/acme/service/actions/workflows/build.yml/dispatches', { ref: 'main' });
    expect(started.status).toBe(204);
    const task = await runner.takeJob();
    expect(task?.secrets?.DEPLOY_KEY).toBe(created.actionsSecret);
    expect(task?.vars?.REGION).toBe('eu-north');
    await runner.finish(task!, ['failed on purpose'], 'RESULT_FAILURE');
  });

  test('CORE-18 a notification mail reaches the right person', async ({ as, mail, newRepository }) => {
    const repo = await newRepository();
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
    // One short word: mail headers are folded at spaces.
    const title = `mail-${randomUUID().slice(0, 8)}`;
    await as.alice.ok('POST', `/repos/${repo}/issues`, { title, assignees: ['bob'] });
    const sent = await mail.waitForMail('assignment', (m) => m.data.includes(title));
    expect(sent.recipients).toEqual(['bob@example.test']);
  });
});
