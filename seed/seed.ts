import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { config } from '../environment/config.ts';
import { giteaCommand, sql } from '../environment/deployment.ts';
import { Api, upload } from '../support/api.ts';
import { httpUrl, WorkingCopy } from '../support/git.ts';
import { run, waitFor } from '../support/process.ts';
import { StubRunner } from '../support/runner.ts';
import { PASSWORD, privateDirectory, saveCredentials, sshKey, users, type Credentials, type User } from './accounts.ts';
import { lfsPointer, lfsUpload } from './lfs.ts';

export const LFS_CONTENT = Buffer.from(Array.from({ length: 65_536 }, (_, i) => (i * 31) % 251));
export const RELEASE_ASSET = 'synthetic release asset\n'.repeat(500);

export const WORKFLOW = `name: build
on:
  push:
    branches: [main]
  workflow_dispatch:
jobs:
  build:
    runs-on: stub
    steps:
      - run: echo build
        env:
          KEY: \${{ secrets.DEPLOY_KEY }}
          REGION: \${{ vars.REGION }}
  test:
    runs-on: stub
    needs: build
    steps:
      - run: echo test
`;

/**
 * Fills a clean installation through its public interfaces (REST API, Git, runner protocol), so the
 * stored data is exactly what this version writes. Only the bulk data goes directly into the database.
 */
export async function seed(): Promise<void> {
  const version = config.currentVersion;
  const created = await giteaCommand(version, ['admin', 'user', 'create', '--admin', '--username', 'root', '--password', PASSWORD, '--email', 'root@example.test', '--must-change-password=false']);
  if (created.code !== 0) throw new Error(`Administrator was not created: ${created.stderr}${created.stdout}`);

  const admin = Api.withPassword('root', PASSWORD);
  const tokens = {} as Record<User, string>;
  for (const user of Object.keys(users) as User[]) {
    if (user !== 'root') {
      await admin.ok('POST', '/admin/users', { username: user, email: `${user}@example.test`, password: PASSWORD, full_name: `${user} (synthetic)`, must_change_password: false });
    }
    tokens[user] = (await Api.withPassword(user, PASSWORD).ok('POST', `/users/${user}/tokens`, { name: 'validation', scopes: ['all'] })).sha1;
  }
  const readOnlyToken = (await Api.withPassword('alice', PASSWORD).ok('POST', '/users/alice/tokens', { name: 'read only', scopes: ['read:repository'] })).sha1;
  const as = Object.fromEntries(Object.entries(tokens).map(([user, token]) => [user, Api.withToken(token)])) as Record<User, Api>;
  const url = (user: User, repo: string) => httpUrl(user, tokens[user], repo);

  await profiles(as);
  await publicApp(as, url, tokens);
  const carryover = await organization(as, url);
  await otherRepositories(as, url);
  const service = await actions(as);
  await packages(as);
  await bulk(as, url);

  saveCredentials({ tokens, readOnlyToken, carryover, ...service } satisfies Credentials);
}

type Clients = Record<User, Api>;
type Url = (user: User, repo: string) => string;

async function profiles(as: Clients): Promise<void> {
  await as.alice.ok('PATCH', '/user/settings', { description: 'Zażółć gęślą jaźń 🚀', location: 'Oslo', hide_email: true, theme: 'gitea-dark' });
  await as.bob.ok('PUT', '/user/following/alice');
  fs.mkdirSync(privateDirectory(), { recursive: true });
  for (const name of ['bob', 'wendy', 'deploy'] as const) {
    fs.rmSync(sshKey(name), { force: true });
    await run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${name}@example.test`, '-f', sshKey(name)]);
  }
  for (const user of ['bob', 'wendy'] as const) await as[user].ok('POST', '/user/keys', { title: 'validation', key: publicKey(user) });
  await as.alice.ok('POST', '/user/applications/oauth2', { name: 'synthetic client', redirect_uris: ['http://localhost/callback'], confidential_client: true });
}

const publicKey = (name: 'bob' | 'wendy' | 'deploy') => fs.readFileSync(`${sshKey(name)}.pub`, 'utf8').trim();

/** alice/public-app: history, issues, pull requests, reviews, releases, wiki and LFS. */
async function publicApp(as: Clients, url: Url, tokens: Credentials['tokens']): Promise<void> {
  const repo = 'alice/public-app';
  await as.alice.ok('POST', '/user/repos', { name: 'public-app', description: 'Public app – ünïcode "quotes" <tags>', default_branch: 'main' });

  const copy = await WorkingCopy.init();
  const lfs = lfsPointer(LFS_CONTENT);
  await lfsUpload(Api.withPassword('alice', tokens.alice), repo, LFS_CONTENT);
  await copy.commit('alice', 'Initial commit', { 'README.md': '# Public app\n\nSearch word: quokka\n', 'src/index.js': 'export const version = 1;\n', '.gitattributes': '*.bin filter=lfs diff=lfs merge=lfs -text\n' }, '2025-01-10T10:00:00Z');
  await copy.commit('alice', 'Add asset with LFS', { 'assets/logo.bin': lfs.text }, '2025-01-11T10:00:00Z');
  await copy.tag('alice', 'v1.0.0', 'First release', '2025-01-12T10:00:00Z');
  await copy.commit('bob', 'Add Norwegian and Japanese files', { 'docs/blåbær.md': 'blåbær\n', 'docs/日本語.md': '日本語\n', 'docs/with space.md': 'space\n' }, '2025-02-01T10:00:00Z');
  await copy.git('branch', 'release/1.x', 'v1.0.0^{commit}');
  await copy.git('checkout', '-q', '-b', 'develop');
  await copy.commit('bob', 'Develop: second version', { 'src/index.js': 'export const version = 2;\n' }, '2025-02-02T10:00:00Z');
  await copy.git('checkout', '-q', 'main');
  await copy.commit('alice', 'Update README', { 'README.md': '# Public app\n\nSearch word: quokka\n\nMore text.\n' }, '2025-02-03T10:00:00Z');
  await copy.git('tag', 'v1.1.0-light');
  const branch = async (name: string, files: Record<string, string>) => {
    await copy.git('checkout', '-q', '-b', name, 'main');
    await copy.commit('bob', `Work on ${name}`, files, '2025-03-01T10:00:00Z');
  };
  await branch('feature/merged', { 'src/merged.js': 'export const merged = true;\n' });
  await branch('feature/open', { 'src/open.js': 'line 1\nline 2\nline 3\n' });
  await branch('feature/rejected', { 'src/rejected.js': 'no\n' });
  await copy.push(url('alice', repo), '--all');
  await copy.push(url('alice', repo), '--tags');
  copy.remove();
  await pushed(as.alice, repo);

  await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
  await as.alice.ok('PUT', `/repos/${repo}/topics`, { topics: ['synthetic', 'upgrade-test'] });
  await as.dave.ok('PUT', `/user/starred/${repo}`);
  await as.dave.ok('PUT', `/repos/${repo}/subscription`);

  const label = async (name: string, color: string, extra = {}) => (await as.alice.ok('POST', `/repos/${repo}/labels`, { name, color, ...extra })).id as number;
  const bug = await label('bug', '#d73a4a');
  const high = await label('priority/high', '#b60205', { exclusive: true });
  await label('priority/low', '#0e8a16', { exclusive: true });
  const milestone = (await as.alice.ok('POST', `/repos/${repo}/milestones`, { title: '1.2', description: 'Next', due_on: '2030-06-01T00:00:00Z' })).id;
  const closedMilestone = (await as.alice.ok('POST', `/repos/${repo}/milestones`, { title: '1.0' })).id;
  await as.alice.ok('PATCH', `/repos/${repo}/milestones/${closedMilestone}`, { state: 'closed' });

  const issue = async (user: User, body: object) => (await as[user].ok('POST', `/repos/${repo}/issues`, body)).number as number;
  const first = await issue('alice', { title: 'Login fails with ünïcode 🚀', body: 'Steps:\n\n- [x] one\n- [ ] two\n\nSee @bob', labels: [bug, high], milestone, assignees: ['bob'], due_date: '2030-01-15T00:00:00Z' });
  const second = await issue('dave', { title: 'Question from outside', body: 'How?' });
  const third = await issue('bob', { title: 'Locked and closed', body: 'Done' });
  const comment = await as.bob.ok('POST', `/repos/${repo}/issues/${first}/comments`, { body: `Related to #${second}` });
  await as.alice.ok('POST', `/repos/${repo}/issues/comments/${comment.id}/reactions`, { content: 'heart' });
  const edited = await as.alice.ok('POST', `/repos/${repo}/issues/${first}/comments`, { body: 'First text' });
  await as.alice.ok('PATCH', `/repos/${repo}/issues/comments/${edited.id}`, { body: 'Edited text' });
  await upload201(as.alice, `/repos/${repo}/issues/${first}/assets?name=log.txt`, 'log.txt', 'synthetic log\n');
  await as.alice.ok('POST', `/repos/${repo}/issues/${first}/dependencies`, { owner: 'alice', repo: 'public-app', index: second });
  await as.alice.ok('POST', `/repos/${repo}/issues/${first}/times`, { time: 5400 });
  await as.alice.ok('POST', `/repos/${repo}/issues/${first}/pin`);
  await as.alice.ok('PATCH', `/repos/${repo}/issues/${third}`, { state: 'closed' });

  const pull = async (head: string, title: string) => (await as.bob.ok('POST', `/repos/${repo}/pulls`, { head, base: 'main', title, body: `Changes from ${head}` })).number as number;
  const merged = await pull('feature/merged', 'Merged change');
  await as.alice.ok('POST', `/repos/${repo}/pulls/${merged}/reviews`, { event: 'APPROVED', body: 'Good' });
  await retryMerge(as.alice, repo, merged);
  const open = await pull('feature/open', 'Open change with a review');
  await as.alice.ok('POST', `/repos/${repo}/pulls/${open}/reviews`, { event: 'REQUEST_CHANGES', body: 'Please change line 2', comments: [{ path: 'src/open.js', new_position: 2, body: 'This line' }] });
  await as.bob.ok('POST', `/repos/${repo}/pulls/${open}/requested_reviewers`, { reviewers: ['alice'] });
  const rejected = await pull('feature/rejected', 'Rejected change');
  await as.alice.ok('PATCH', `/repos/${repo}/pulls/${rejected}`, { state: 'closed' });

  const release = await as.alice.ok('POST', `/repos/${repo}/releases`, { tag_name: 'v1.0.0', name: 'Version 1.0', body: 'Notes', prerelease: false });
  await upload201(as.alice, `/repos/${repo}/releases/${release.id}/assets?name=app.txt`, 'app.txt', RELEASE_ASSET);
  await as.alice.ok('POST', `/repos/${repo}/releases`, { tag_name: 'v2.0.0-rc1', target_commitish: 'develop', name: 'Candidate', prerelease: true });
  await as.alice.ok('POST', `/repos/${repo}/releases`, { tag_name: 'v3.0.0', target_commitish: 'main', name: 'Draft', draft: true });

  await wiki(as.alice, repo, { Home: 'Welcome', 'Übersicht and more': 'Page with a special name', 'Setup/Linux': 'Nested' });
}

/** Gitea notices the first push in the background. Until then the repository counts as empty. */
async function pushed(api: Api, repo: string): Promise<void> {
  await waitFor(`${repo} is not empty`, async () => (await api.ok('GET', `/repos/${repo}`)).empty === false);
}

/** Mergeability is calculated in the background, so the first attempt can be too early. */
async function retryMerge(api: Api, repo: string, number: number): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const reply = await api.send('POST', `/repos/${repo}/pulls/${number}/merge`, { Do: 'merge', delete_branch_after_merge: false });
    if (reply.status === 200) return;
    if (attempt === 50) throw new Error(`Merge answered ${reply.status}: ${JSON.stringify(reply.body)}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function upload201(api: Api, path: string, name: string, content: string): Promise<void> {
  const response = await api.raw('POST', `/api/v1${path}`, upload(name, content));
  if (response.status !== 201) throw new Error(`Upload to ${path} answered ${response.status}: ${await response.text()}`);
}

async function wiki(api: Api, repo: string, pages: Record<string, string>): Promise<void> {
  for (const [title, text] of Object.entries(pages)) {
    await api.ok('POST', `/repos/${repo}/wiki/new`, { title, content_base64: Buffer.from(text).toString('base64'), message: `Add ${title}` });
  }
}

/** acme: private repositories with access through teams. */
async function organization(as: Clients, url: Url): Promise<Credentials['carryover']> {
  await as.alice.ok('POST', '/orgs', { username: 'acme', full_name: 'Acme (synthetic)', visibility: 'limited' });
  for (const name of ['service', 'carryover', 'archive']) await as.alice.ok('POST', '/orgs/acme/repos', { name, private: true, default_branch: 'main' });

  const team = async (name: string, permission: string, units: Record<string, string>, member: User, repos: string[]) => {
    const { id } = await as.alice.ok('POST', '/orgs/acme/teams', { name, permission, units_map: units, includes_all_repositories: false, can_create_org_repo: false });
    await as.alice.ok('PUT', `/teams/${id}/members/${member}`);
    for (const repo of repos) await as.alice.ok('PUT', `/teams/${id}/repos/acme/${repo}`);
  };
  const all = (mode: string) => Object.fromEntries(['code', 'issues', 'pulls', 'releases', 'wiki', 'projects', 'packages', 'actions'].map((u) => [`repo.${u}`, mode]));
  await team('developers', 'write', all('write'), 'bob', ['service', 'carryover']);
  await team('readers', 'read', { 'repo.code': 'read', 'repo.issues': 'read' }, 'carol', ['service', 'archive']);
  await team('writers', 'write', { 'repo.wiki': 'write' }, 'wendy', ['service']);

  for (const name of ['service', 'carryover', 'archive']) {
    const copy = await WorkingCopy.init();
    await copy.commit('alice', 'Initial commit', { 'README.md': `# ${name}\n`, 'config.yml': 'key: value\n' }, '2025-01-10T10:00:00Z');
    await copy.git('checkout', '-q', '-b', 'feature/pending');
    await copy.commit('bob', 'Pending work', { 'pending.txt': 'pending\n' }, '2025-01-11T10:00:00Z');
    await copy.push(url('alice', `acme/${name}`), '--all');
    copy.remove();
    await pushed(as.alice, `acme/${name}`);
  }
  await wiki(as.alice, 'acme/service', { Home: 'Internal handbook' });
  await as.alice.ok('POST', '/repos/acme/service/branch_protections', { rule_name: 'main', enable_push: true, enable_push_whitelist: true, push_whitelist_usernames: ['alice'], required_approvals: 1, enable_status_check: true, status_check_contexts: ['ci/*'], block_on_rejected_reviews: true });
  await as.alice.ok('POST', '/repos/acme/service/branch_protections', { rule_name: 'release/**', enable_push: false });
  await as.alice.ok('POST', '/repos/acme/service/tag_protections', { name_pattern: 'v*', whitelist_usernames: ['alice'] });
  await as.alice.ok('POST', '/repos/acme/service/keys', { title: 'deploy', key: publicKey('deploy'), read_only: true });
  await as.alice.ok('PATCH', '/repos/acme/archive', { archived: true });

  const issue = (await as.bob.ok('POST', '/repos/acme/carryover/issues', { title: 'Open before the upgrade', body: 'Closed after it' })).number;
  const pull = (await as.bob.ok('POST', '/repos/acme/carryover/pulls', { head: 'feature/pending', base: 'main', title: 'Merge after the upgrade' })).number;
  return { issue, pull };
}

async function otherRepositories(as: Clients, url: Url): Promise<void> {
  await as.alice.ok('POST', '/user/repos', { name: 'private-lib', private: true, auto_init: true, license: 'MIT', default_branch: 'main' });
  await as.alice.ok('PUT', '/repos/alice/private-lib/collaborators/bob', { permission: 'read' });

  await as.bob.ok('POST', '/repos/alice/public-app/forks', {});
  const copy = await WorkingCopy.clone(url('bob', 'bob/public-app'));
  await copy.git('checkout', '-q', '-b', 'from-fork');
  await copy.commit('bob', 'Change from a fork', { 'fork.txt': 'fork\n' }, '2025-04-01T10:00:00Z');
  await copy.push(url('bob', 'bob/public-app'), 'from-fork');
  copy.remove();
  await as.bob.ok('POST', '/repos/alice/public-app/pulls', { head: 'bob:from-fork', base: 'main', title: 'Pull request from a fork' });

  await as.alice.ok('POST', '/user/repos', { name: 'old-name', auto_init: true, default_branch: 'main' });
  await as.alice.ok('PATCH', '/repos/alice/old-name', { name: 'new-name' });
}

/** Secrets, variables, a webhook and finished workflow runs in acme/service. */
async function actions(as: Clients): Promise<Pick<Credentials, 'runner' | 'hookSecret' | 'actionsSecret'>> {
  const repo = '/repos/acme/service';
  const hookSecret = 'synthetic-hook-secret';
  const actionsSecret = 'synthetic-deploy-key';
  await as.alice.ok('PATCH', repo, { has_actions: true });
  await as.alice.ok('PUT', `${repo}/actions/secrets/DEPLOY_KEY`, { data: actionsSecret });
  await as.alice.ok('POST', `${repo}/actions/variables/REGION`, { value: 'eu-north' });

  const { token } = await as.root.ok('GET', '/admin/runners/registration-token');
  const runner = await StubRunner.register(token, 'stub-runner');
  await as.alice.ok('POST', `${repo}/contents/.gitea/workflows/build.yml`, { branch: 'main', message: 'Add workflow', content: Buffer.from(WORKFLOW).toString('base64') });
  const stub = new StubRunner(runner);
  for (const result of ['RESULT_SUCCESS', 'RESULT_FAILURE']) {
    const task = await stub.takeJob();
    if (!task) throw new Error('No workflow job was offered to the runner');
    if (task.secrets?.DEPLOY_KEY !== actionsSecret) throw new Error('The runner did not receive the secret');
    await stub.finish(task, [`log line of a job with ${result}`], result);
  }

  // The last step, so that the webhook has no deliveries from the seed itself.
  await as.alice.ok('POST', `${repo}/hooks`, {
    type: 'gitea', active: true, events: ['push', 'issues'],
    config: { url: `http://host.docker.internal:${config.webhookPort}/hook`, content_type: 'json', secret: hookSecret },
  });
  return { runner, hookSecret, actionsSecret };
}

async function packages(as: Clients): Promise<void> {
  const response = await as.alice.raw('PUT', '/api/packages/alice/generic/tool/1.0.0/tool.bin', LFS_CONTENT.subarray(0, 4096));
  if (response.status !== 201) throw new Error(`Package upload answered ${response.status}`);
}

/** acme/bulk: many comments and a large repository, so that backup and migration have something to do. */
async function bulk(as: Clients, url: Url): Promise<void> {
  if (config.bulkComments === 0 && config.bulkMegabytes === 0) return;
  await as.alice.ok('POST', '/orgs/acme/repos', { name: 'bulk', private: true, default_branch: 'main' });
  const copy = await WorkingCopy.init();
  const files = Object.fromEntries(Array.from({ length: Math.max(1, config.bulkMegabytes) }, (_, i) => [`data/${i}.bin`, new Uint8Array(randomBytes(1024 * 1024))]));
  await copy.commit('alice', 'Bulk data', files, '2025-01-10T10:00:00Z');
  await copy.push(url('alice', 'acme/bulk'), 'main');
  copy.remove();
  await as.alice.ok('POST', '/repos/acme/bulk/issues', { title: 'Issue with many comments', body: 'Bulk' });
  await sql(`
    insert into comment (type, poster_id, issue_id, content, tree_path, created_unix, updated_unix)
    select 0, i.poster_id, i.id, 'Synthetic comment ' || n || ' ' || repeat(md5(n::text), 8), 'src/' || md5(n::text), 1735689600 + n, 1735689600 + n
    from issue i join repository r on r.id = i.repo_id, generate_series(1, ${config.bulkComments}) n
    where r.lower_name = 'bulk';
    update issue set num_comments = ${config.bulkComments} where repo_id = (select id from repository where lower_name = 'bulk');
    analyze comment;`);
}
