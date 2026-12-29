import fs from 'node:fs';
import type { Page } from '@playwright/test';
import { baseURL, config } from '../environment/config.ts';
import { compose, sql } from '../environment/deployment.ts';
import { PASSWORD, privateDirectory, type User } from '../seed/accounts.ts';
import { lfsPointer, lfsUpload } from '../seed/lfs.ts';
import { Api, upload } from './api.ts';
import { base64, expect, test as base } from './fixtures.ts';
import { git, httpUrl, sshEnv, WorkingCopy } from './git.ts';
import { run, waitFor } from './process.ts';
import { WebSession } from './web-session.ts';

export { expect };

/** The roles of the permissions matrix, from no access to full access, and who has them in a vault. */
export const ROLES = { anonymous: undefined, outsider: 'dave', reader: 'carol', writer: 'bob', admin: 'wendy', owner: 'alice' } as const;
export type Role = keyof typeof ROLES;
export const RANK = Object.keys(ROLES) as Role[];
export const atLeast = (role: Role, needed: Role) => RANK.indexOf(role) >= RANK.indexOf(needed);

/** A private repository of alice with one object of every kind. Every text contains the marker. */
export interface Vault {
  /** alice/<name> */
  repo: string;
  name: string;
  /** In every file, title, comment and attachment. If it appears in an answer, content was disclosed. */
  marker: string;
  id: number;
  commit: string;
  /** Git object of secret.txt, needed to change the file. */
  fileSha: string;
  /** A public key that is not registered anywhere. */
  unusedKey: string;
  issue: number;
  pull: number;
  comment: number;
  label: number;
  milestone: number;
  release: number;
  asset: number;
  attachment: { id: number; uuid: string };
  hook: number;
  key: number;
  lfs: { oid: string; size: number };
  /** Address for Git as the owner. */
  ownerUrl: string;
}

let counter = 0;
export const unique = (prefix = 'uv') => `${prefix}-${process.pid}-${++counter}`;

export async function writeFile(api: Api, repo: string, name: string, text: string, branch = 'main', newBranch?: string): Promise<any> {
  return api.ok('POST', `/repos/${repo}/contents/${name}`, { branch, ...(newBranch ? { new_branch: newBranch } : {}), message: `Add ${name}`, content: base64(text) });
}

export const permit = (alice: Api, repo: string, user: User, permission: 'read' | 'write' | 'admin') =>
  alice.ok('PUT', `/repos/${repo}/collaborators/${user}`, { permission });
export const remove = (alice: Api, repo: string, user: User) => alice.ok('DELETE', `/repos/${repo}/collaborators/${user}`);

/** carol may read, bob may write, wendy is administrator. */
export async function withRoles(alice: Api, vault: Vault): Promise<Vault> {
  await permit(alice, vault.repo, 'carol', 'read');
  await permit(alice, vault.repo, 'bob', 'write');
  await permit(alice, vault.repo, 'wendy', 'admin');
  return vault;
}

export async function createVault(as: Record<User, Api>, tokens: Record<User, string>, [deployKey, unusedKey]: [string, string], prefix = 'vault'): Promise<Vault> {
  const name = unique(prefix);
  const repo = `alice/${name}`;
  const marker = `MARKER-${name}`;
  const api = as.alice;
  const path = `/repos/${repo}`;
  const { id } = await api.ok('POST', '/user/repos', { name, description: marker, private: true, auto_init: true, default_branch: 'main' });
  await writeFile(api, repo, 'secret.txt', marker);
  await api.ok('POST', `${path}/branches`, { new_branch_name: 'other', old_ref_name: 'main' });
  await writeFile(api, repo, 'pull.txt', marker, 'main', 'change');
  const fileSha = (await api.ok('GET', `${path}/contents/secret.txt`)).sha;
  const { commit } = await api.ok('GET', `${path}/branches/main`);
  const label = (await api.ok('POST', `${path}/labels`, { name: marker, color: '#d73a4a' })).id;
  const milestone = (await api.ok('POST', `${path}/milestones`, { title: marker })).id;
  const issue = (await api.ok('POST', `${path}/issues`, { title: marker, body: marker, labels: [label], milestone })).number;
  const comment = (await api.ok('POST', `${path}/issues/${issue}/comments`, { body: marker })).id;
  const attachment = await (await api.raw('POST', `/api/v1${path}/issues/${issue}/assets?name=secret.txt`, upload('secret.txt', marker))).json() as Vault['attachment'];
  const pull = (await api.ok('POST', `${path}/pulls`, { head: 'change', base: 'main', title: marker })).number;
  const release = (await api.ok('POST', `${path}/releases`, { tag_name: 'v1', name: marker, body: marker })).id;
  const asset = (await (await api.raw('POST', `/api/v1${path}/releases/${release}/assets?name=secret.txt`, upload('secret.txt', marker))).json() as { id: number }).id;
  const hook = (await api.ok('POST', `${path}/hooks`, { type: 'gitea', active: false, events: ['push'], config: { url: `http://host.docker.internal:${config.webhookPort}/${marker}`, content_type: 'json' } })).id;
  const key = (await api.ok('POST', `${path}/keys`, { title: marker, key: deployKey, read_only: true })).id;
  await api.ok('POST', `${path}/wiki/new`, { title: 'Home', content_base64: base64(marker) });
  await api.ok('POST', `${path}/actions/variables/REGION`, { value: marker });
  await api.ok('PUT', `${path}/actions/secrets/KEY`, { data: marker });
  const object = Buffer.from(`LFS ${marker}`);
  await lfsUpload(Api.withPassword('alice', tokens.alice), repo, object);
  return { repo, name, marker, id, commit: commit.id, fileSha, unusedKey, issue, pull, comment, label, milestone, release, asset, attachment: { id: attachment.id, uuid: attachment.uuid }, hook, key, lfs: { oid: lfsPointer(object).oid, size: object.length }, ownerUrl: httpUrl('alice', tokens.alice, repo) };
}

/**
 * Columns that are not compared. The first ones change with every request of a user, also with a refused
 * one. The others, and the tables for language statistics and the search index, are results that Gitea calculates
 * in the background after a permitted change of a branch, up to four seconds later. A merge also sets has_merged.
 * None of them says anything about contents, settings or permissions.
 */
const ACTIVITY = ['access_token.updated_unix', 'public_key.updated_unix', 'user.last_login_unix', 'user.updated_unix',
  ...['status', 'conflicted_files', 'changed_protected_files', 'commits_ahead', 'commits_behind', 'merge_base', 'merged_unix'].map((column) => `pull_request.${column}`)];

/** The state of the application: every table of the database and every file of the repositories. */
export type State = Record<string, string>;

export async function state(): Promise<State> {
  const ignored = ACTIVITY.map((column) => `'${column}'`).join(', ');
  const rows = await sql(`
    select format('select %L, count(*) || '':'' || coalesce(md5(string_agg(row(%s)::text, chr(10) order by row(%s)::text)), '''') from %I', 'table ' || table_name, columns, columns, table_name)
    from (
      select table_name, string_agg(quote_ident(column_name), ', ' order by ordinal_position) as columns
      from information_schema.columns
      where table_schema = 'public' and table_name not in ('language_stat', 'repo_indexer_status') and table_name || '.' || column_name not in (${ignored})
      group by table_name
    ) tables order by table_name \\gexec`);
  // Names and sizes are enough: a Git object is named after its content, a reference is read completely.
  const files = await compose(config.targetVersion, ['exec', '-T', 'gitea', 'sh', '-c', `
    cd /data/git/repositories
    find . -type f ! -name '*.lock' ! -path '*/info/commit-graph*' ! -path '*/objects/info/*' -exec stat -c 'file %n	%s' {} +
    for repo in */*.git; do
      refs=$(git -c safe.directory='*' -C "$repo" for-each-ref --format='%(refname) %(objectname)') || exit 1
      echo "refs $repo	$(echo "$refs" | md5sum) $(cat "$repo/HEAD")"
    done
    find /data/git/lfs /data/gitea/attachments -type f ! -path '*/tmp/*' -exec stat -c 'file %n	%s' {} +`]);
  return Object.fromEntries([...rows.split('\n'), ...files.trim().split('\n')].map((line) => {
    const [name, ...value] = line.split('\t');
    return [name, value.join('\t')];
  }));
}

/** Names of the tables, references and files that are different. */
export function changes(before: State, after: State): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => before[name] !== after[name]).sort();
}

/**
 * The state after background work of earlier steps has ended, such as notifications and activities. Gitea
 * writes some of them two seconds later, so one equal comparison is not enough before a refused action.
 */
export async function quietState(equal = 1): Promise<State> {
  let last = await state();
  let same = 0;
  return waitFor('no more background changes', async () => {
    await pause(1);
    const next = await state();
    same = changes(last, next).length === 0 ? same + 1 : 0;
    last = next;
    return same >= equal && next;
  }, 60, 0);
}

/** Runs an action and proves that it changed nothing in the application. */
export async function unchanged<T>(action: () => Promise<T>, what = 'changes after a refused action'): Promise<T> {
  const before = await quietState(3);
  const result = await action();
  expect(changes(before, await quietState()), what).toEqual([]);
  return result;
}

export const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

interface TestFixtures {
  /** A vault of this test. carol may read, bob may write, wendy is administrator, dave has no access. */
  vault: Vault;
  /** Signs in through the page and opens an address. The page keeps its session. */
  signIn: (page: Page, user: User, path?: string) => Promise<void>;
}

interface WorkerFixtures {
  newVault: (prefix?: string) => Promise<Vault>;
  /** Shared by tests that do not depend on its exact content. */
  sharedVault: Vault;
  /** Sessions of the web interface that existed before the permissions of a test were changed. */
  session: Record<User, WebSession>;
  /** Every user has an SSH key. */
  sshAs: (user: User) => NodeJS.ProcessEnv;
  http: (role: Role, repo: string) => string;
  /** A new SSH key that is not registered yet. */
  newKey: () => Promise<{ publicKey: string; env: NodeJS.ProcessEnv }>;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  sshAs: [async ({ as }, use) => {
    const file = (user: User) => `${privateDirectory()}/id_security_${user}`;
    for (const user of ['alice', 'bob', 'carol', 'dave', 'wendy'] as User[]) {
      if (fs.existsSync(file(user))) continue;
      await run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', `${user}@example.test`, '-f', file(user)]);
      await as[user].ok('POST', '/user/keys', { title: 'authorization tests', key: fs.readFileSync(`${file(user)}.pub`, 'utf8').trim() });
    }
    await use((user) => sshEnv(file(user)));
  }, { scope: 'worker' }],
  http: [async ({ created }, use) => {
    await use((role, repo) => {
      const user = ROLES[role];
      return user ? httpUrl(user, created.tokens[user], repo) : `${baseURL}/${repo}.git`;
    });
  }, { scope: 'worker' }],
  session: [async ({}, use) => {
    const entries = await Promise.all((['alice', 'bob', 'carol', 'dave', 'wendy', 'root'] as User[]).map(async (user) => [user, await WebSession.login(user, PASSWORD)]));
    await use(Object.fromEntries(entries));
  }, { scope: 'worker' }],
  newKey: [async ({}, use) => {
    await use(async () => {
      const file = `${privateDirectory()}/${unique('key')}`;
      fs.rmSync(file, { force: true });
      await run('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'synthetic@example.test', '-f', file]);
      return { publicKey: fs.readFileSync(`${file}.pub`, 'utf8').trim(), env: sshEnv(file) };
    });
  }, { scope: 'worker' }],
  newVault: [async ({ as, created, newKey }, use) => {
    await use(async (prefix) => createVault(as, created.tokens, [(await newKey()).publicKey, (await newKey()).publicKey], prefix));
  }, { scope: 'worker' }],
  sharedVault: [async ({ as, newVault }, use) => use(await withRoles(as.alice, await newVault('shared'))), { scope: 'worker' }],
  vault: async ({ as, newVault }, use) => use(await withRoles(as.alice, await newVault())),
  signIn: async ({}, use) => {
    await use(async (page, user, path = '/') => {
      await page.goto('/user/login');
      await page.locator('input[name=user_name]').fill(user);
      await page.locator('input[name=password]').fill(PASSWORD);
      await page.locator('form button.primary').first().click();
      await expect(page).not.toHaveURL(/login/);
      await page.goto(path);
    });
  },
});

/** Creates a token with these scopes for a user. */
export async function newToken(user: User, scopes: string[]): Promise<{ id: number; sha1: string }> {
  return Api.withPassword(user, PASSWORD).ok('POST', `/users/${user}/tokens`, { name: unique('token'), scopes });
}

/** bob allows a synthetic application to use his account, as in a browser. */
export async function authorizeOAuth(owner: Api, session: WebSession, scope: string) {
  const redirect_uri = 'http://localhost/callback';
  const app = await owner.ok('POST', '/user/applications/oauth2', { name: unique('application'), redirect_uris: [redirect_uri], confidential_client: true });
  const exchange = (fields: object) => fetch(`${baseURL}/login/oauth/access_token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: app.client_id, client_secret: app.client_secret, ...fields }),
  });
  await session.get(`/login/oauth/authorize?${new URLSearchParams({ client_id: app.client_id, redirect_uri, response_type: 'code', state: 'x', scope })}`);
  const granted = await session.post('/login/oauth/grant', { client_id: app.client_id, redirect_uri, state: 'x', scope, nonce: '', granted: 'true' });
  const code = new URL(granted.headers.get('location') ?? '').searchParams.get('code');
  const tokens = (await (await exchange({ grant_type: 'authorization_code', code, redirect_uri })).json()) as { access_token: string; refresh_token: string };
  const id = Number(await sql(`select g.id from oauth2_grant g join oauth2_application a on a.id = g.application_id where a.client_id = '${app.client_id}'`));
  return { accessToken: tokens.access_token, grant: { id, application: app.id as number }, refresh: () => exchange({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }) };
}

/** Answers that must not differ: the name of the repository is part of some of them. */
export async function answer(response: Response, repo: string): Promise<string> {
  const [owner, name] = repo.split('/');
  const text = (await response.text()).replaceAll(`${owner}%2F${name}`, '{repo}').replaceAll(repo, '{repo}').replaceAll(name, '{name}')
    // The page contains a token for forms and the time that it took.
    .replace(/csrf[^\n]*/gi, '').replace(/<strong>\d+m?s<\/strong>/g, '').replace(/Page:[^\n]*/g, '');
  return `${response.status} ${(response.headers.get('location') ?? '').replaceAll(repo, '{repo}')} ${text}`;
}

/** The authorization that Gitea gives to the LFS client of a user, over SSH. Valid for 24 hours by default. */
export async function lfsAuthorization(env: NodeJS.ProcessEnv, repo: string, operation: 'upload' | 'download'): Promise<Record<string, string>> {
  // An alias, because Git brings its own shell on Windows.
  const result = await git(['-c', `alias.lfs-authorize=!eval "$GIT_SSH_COMMAND -p ${config.sshPort} git@localhost git-lfs-authenticate ${repo}.git ${operation}" #`, 'lfs-authorize'], env);
  if (result.code !== 0) throw new Error(`git-lfs-authenticate: ${result.stderr.trim()}`);
  return { ...JSON.parse(result.stdout).header, Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/vnd.git-lfs+json' };
}

export { WebSession, WorkingCopy, waitFor };
