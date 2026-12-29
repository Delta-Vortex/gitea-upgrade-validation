import type { Api } from './api.ts';
import { Api as Client } from './api.ts';
import { lfsPointer } from '../seed/lfs.ts';
import type { User } from '../seed/accounts.ts';
import { base64 } from './fixtures.ts';
import { git, sshUrl, WorkingCopy } from './git.ts';
import { ROLES, unique, waitFor, writeFile, type Role, type Vault, type WebSession } from './security.ts';

export interface Actor {
  role: Role;
  api: Api;
  /** The API with user name and token, as the LFS client uses it. */
  basic: Api;
  web: WebSession;
  /** Address for Git over HTTP. */
  http: string;
  /** Environment for Git over SSH. An anonymous visitor has no key. */
  ssh?: NodeJS.ProcessEnv;
  /** The owner, to prepare something. */
  owner: Api;
  vault: Vault;
}

type Channel = 'Browser' | 'REST API' | 'Git HTTP' | 'Git SSH';
export interface Entry {
  name: string;
  channel: Channel;
  /** The lowest role that may do it. */
  from: Role;
  changes?: boolean;
  /** Done by the owner before every attempt. Not part of what is compared. */
  prepare?: (actor: Actor) => Promise<string>;
  /** Returns whether Gitea allowed it. */
  run: (actor: Actor, prepared: string) => Promise<boolean>;
  /** Ends or moves the repository. It needs one of its own. */
  final?: boolean;
  /** A confirmed defect allows it for this role. tests/security/security-defects.spec.ts covers it. */
  defect?: { role: Role; bug: string };
  /** For the document: a difference to another interface, or a behaviour that may surprise. */
  note?: string;
}

const path = ({ vault }: Actor) => `/repos/${vault.repo}`;
const success = (status: number) => status >= 200 && status < 300;
const call = async (actor: Actor, method: string, part: string, body?: unknown) => success((await actor.api.send(method, `${path(actor)}${part}`, body)).status);
/** The page shows content of the repository. Another status or another page is a refusal. */
const shows = async ({ web, vault }: Actor, part: string, text = vault.marker) => {
  const response = await web.get(`/${vault.repo}${part}`);
  return response.status === 200 && (await response.text()).includes(text);
};
const submit = async ({ web, vault }: Actor, part: string, fields: Record<string, string>) => {
  const { status, headers } = await web.post(`/${vault.repo}${part}`, fields);
  return success(status) || (status === 303 && !headers.get('location')?.includes('/user/login'));
};

const read = (name: string, channel: Channel, run: Entry['run'], from: Role = 'reader'): Entry => ({ name, channel, from, run });
const write = (name: string, channel: Channel, from: Role, run: Entry['run'], extra: Partial<Entry> = {}): Entry => ({ name, channel, from, run, changes: true, ...extra });

const newBranch = async (a: Actor) => {
  const name = unique('branch');
  await a.owner.ok('POST', `${path(a)}/branches`, { new_branch_name: name, old_ref_name: 'main' });
  return name;
};

const browser: Entry[] = [
  read('Open the repository and a file', 'Browser', async (a) => await shows(a, '') && await shows(a, '/src/branch/main/secret.txt')),
  read('Download a file and an archive', 'Browser', async (a) => await shows(a, '/raw/branch/main/secret.txt') && success((await a.web.get(`/${a.vault.repo}/archive/main.zip`)).status)),
  read('Open an issue and its attachment', 'Browser', async (a) => await shows(a, `/issues/${a.vault.issue}`) && (await (await a.web.get(`/attachments/${a.vault.attachment.uuid}`)).text()) === a.vault.marker),
  read('Open the wiki and a release', 'Browser', async (a) => await shows(a, '/wiki/Home') && await shows(a, '/releases')),
  write('Create an issue', 'Browser', 'reader', (a) => submit(a, '/issues/new', { title: unique('issue') })),
  write('Create a file on a branch', 'Browser', 'writer', async (a) => submit(a, '/_new/main/', {
    tree_path: `${unique('web')}.txt`, content: 'text', commit_choice: 'direct', commit_summary: 'Add a file',
    last_commit: (await a.owner.ok('GET', `${path(a)}/branches/main`)).commit.id,
  })),
  write('Create a label', 'Browser', 'writer', (a) => submit(a, '/labels/new', { title: unique('label'), color: '#00ff00' })),
  write('Create a release', 'Browser', 'writer', (a) => submit(a, '/releases/new', { tag_name: unique('web'), tag_target: 'main', title: 'Release' })),
  read('Open the settings', 'Browser', async (a) => (await a.web.get(`/${a.vault.repo}/settings`)).status === 200, 'admin'),
  write('Change the description', 'Browser', 'admin', (a) => submit(a, '/settings', { action: 'update', repo_name: a.vault.name, description: unique('text') })),
  write('Add a webhook', 'Browser', 'admin', (a) => submit(a, '/settings/hooks/gitea/new', { payload_url: `http://hook.test/${unique()}`, http_method: 'POST', content_type: '1', events: 'push_only' })),
  write('Protect a branch', 'Browser', 'admin', (a) => submit(a, '/settings/branches/edit', { rule_name: unique('rule') })),
  write('Add a secret for Actions', 'Browser', 'admin', (a) => submit(a, '/settings/actions/secrets', { name: unique('S').replaceAll('-', '_'), data: 'text' }), { note: 'The REST API allows it only for the owner' }),
  write('Delete the repository', 'Browser', 'owner', (a) => submit(a, '/settings', { action: 'delete', repo_name: a.vault.name }), { final: true }),
];

const api: Entry[] = [
  read('Read the repository, a file and an issue', 'REST API', async (a) => await call(a, 'GET', '') && await call(a, 'GET', '/contents/secret.txt') && await call(a, 'GET', `/issues/${a.vault.issue}`)),
  read('List the collaborators', 'REST API', (a) => call(a, 'GET', '/collaborators')),
  write('Create an issue', 'REST API', 'reader', (a) => call(a, 'POST', '/issues', { title: unique('issue') })),
  write('Comment on an issue', 'REST API', 'reader', (a) => call(a, 'POST', `/issues/${a.vault.issue}/comments`, { body: unique('comment') })),
  write('Request a review', 'REST API', 'reader', (a) => call(a, 'POST', `/pulls/${a.vault.pull}/requested_reviewers`, { reviewers: ['bob'] }), {
    prepare: async (a) => String((await a.owner.send('DELETE', `${path(a)}/pulls/${a.vault.pull}/requested_reviewers`, { reviewers: ['bob'] })).status),
    note: 'Intended for all collaborators',
  }),
  write('Close an issue of another user', 'REST API', 'writer', (a, number) => call(a, 'PATCH', `/issues/${number}`, { state: 'closed' }), {
    prepare: async (a) => String((await a.owner.ok('POST', `${path(a)}/issues`, { title: unique('issue') })).number),
  }),
  write('Create a file', 'REST API', 'writer', (a) => call(a, 'POST', `/contents/${unique('api')}.txt`, { branch: 'main', message: 'Add a file', content: base64('text') })),
  write('Create and delete a branch', 'REST API', 'writer', async (a, name) => {
    const created = await call(a, 'POST', '/branches', { new_branch_name: `${name}-new`, old_ref_name: 'main' });
    const deleted = await call(a, 'DELETE', `/branches/${name}`);
    if (created !== deleted) throw new Error(`created: ${created}, deleted: ${deleted}`);
    return created;
  }, { prepare: newBranch }),
  write('Create a release', 'REST API', 'writer', (a) => call(a, 'POST', '/releases', { tag_name: unique('api') })),
  write('Create a label', 'REST API', 'writer', (a) => call(a, 'POST', '/labels', { name: unique('label'), color: '#00ff00' })),
  write('Merge a pull request', 'REST API', 'writer', (a, number) => call(a, 'POST', `/pulls/${number}/merge`, { Do: 'merge' }), {
    prepare: async (a) => {
      const branch = unique('merge');
      await writeFile(a.owner, a.vault.repo, `${branch}.txt`, 'text', 'main', branch);
      const { number } = await a.owner.ok('POST', `${path(a)}/pulls`, { head: branch, base: 'main', title: branch });
      await waitFor('the pull request is mergeable', async () => (await a.owner.ok('GET', `${path(a)}/pulls/${number}`)).mergeable === true);
      return String(number);
    },
  }),
  write('Change the description', 'REST API', 'admin', (a) => call(a, 'PATCH', '', { description: unique('text') })),
  write('Add a collaborator', 'REST API', 'admin', (a) => call(a, 'PUT', '/collaborators/root', { permission: 'read' }), {
    prepare: async (a) => String((await a.owner.send('DELETE', `${path(a)}/collaborators/root`)).status),
  }),
  write('Add a webhook', 'REST API', 'admin', (a) => call(a, 'POST', '/hooks', { type: 'gitea', active: false, events: ['push'], config: { url: `http://hook.test/${unique()}`, content_type: 'json' } })),
  write('Protect a branch', 'REST API', 'admin', (a) => call(a, 'POST', '/branch_protections', { rule_name: unique('rule') })),
  read('List the deploy keys', 'REST API', (a) => call(a, 'GET', '/keys'), 'admin'),
  write('Add a secret for Actions', 'REST API', 'owner', (a) => call(a, 'PUT', `/actions/secrets/${unique('S').replaceAll('-', '_')}`, { data: 'text' }), { note: 'The browser allows it for administrators too' }),
  write('Transfer the repository', 'REST API', 'owner', (a) => call(a, 'POST', '/transfer', { new_owner: 'acme' }), { final: true }),
  write('Delete the repository', 'REST API', 'owner', (a) => call(a, 'DELETE', ''), { final: true }),
];

/** The same operations for both ways to use Git. */
function gitEntries(channel: 'Git HTTP' | 'Git SSH'): Entry[] {
  const url = (a: Actor, repo = a.vault.repo) => (channel === 'Git HTTP' ? a.http.replace(`${a.vault.repo}.git`, `${repo}.git`) : sshUrl(repo));
  const env = (a: Actor) => (channel === 'Git SSH' ? a.ssh! : {});
  const push = async (a: Actor, prepare: (copy: WorkingCopy) => Promise<string>, repo?: string) => {
    // The owner prepares the copy, so that only the push decides.
    const copy = await WorkingCopy.init();
    try {
      await copy.git('fetch', '-q', ownerUrl(a, repo), 'HEAD');
      await copy.git('reset', '-q', '--hard', 'FETCH_HEAD');
      return (await git(['push', url(a, repo), await prepare(copy)], env(a), copy.directory)).code === 0;
    } finally {
      copy.remove();
    }
  };
  const ownerUrl = (a: Actor, repo = a.vault.repo) => a.vault.ownerUrl.replace(`${a.vault.repo}.git`, `${repo}.git`);
  return [
    read('Clone the code', channel, async (a) => (await git(['ls-remote', '--exit-code', url(a)], env(a))).code === 0),
    read('Clone the wiki', channel, async (a) => (await git(['ls-remote', '--exit-code', url(a, `${a.vault.repo}.wiki`)], env(a))).code === 0),
    write('Push to a branch', channel, 'writer', (a) => push(a, async (copy) => {
      await copy.commit('carol', 'Change', { [`${unique('git')}.txt`]: 'text' });
      return 'HEAD:main';
    })),
    write('Push a tag', channel, 'writer', (a) => push(a, async () => `HEAD:refs/tags/${unique('tag')}`)),
    write('Delete a branch', channel, 'writer', (a, name) => push(a, async () => `:${name}`), { prepare: newBranch }),
    write('Push to the wiki', channel, 'writer', (a) => push(a, async (copy) => {
      await copy.commit('carol', 'Change', { [`${unique('page')}.md`]: 'text' });
      return 'HEAD:main';
    }, `${a.vault.repo}.wiki`), channel === 'Git HTTP' ? { defect: { role: 'reader', bug: 'BUG-024' } } : {}),
    write('Open a pull request with a push (refs/for)', channel, 'reader', (a) => push(a, async (copy) => {
      await copy.commit('carol', 'Proposal', { [`${unique('agit')}.txt`]: 'text' });
      return `HEAD:refs/for/main/${unique('topic')}`;
    }), { note: 'Documented AGit workflow. The branch does not change' }),
  ];
}

const LFS = { Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/octet-stream' };
const lfs: Entry[] = [
  read('Download an LFS object', 'Git HTTP', async (a) => success((await a.basic.raw('GET', `/${a.vault.repo}.git/info/lfs/objects/${a.vault.lfs.oid}`)).status)),
  write('Upload an LFS object', 'Git HTTP', 'writer', async (a) => {
    const content = Buffer.from(unique('object'));
    return success((await a.basic.raw('PUT', `/${a.vault.repo}.git/info/lfs/objects/${lfsPointer(content).oid}/${content.length}`, content, LFS)).status);
  }),
];

export const MATRIX: Entry[] = [...browser, ...api, ...gitEntries('Git HTTP'), ...lfs, ...gitEntries('Git SSH')];

export function actor(role: Role, vault: Vault, tools: { as: Record<User, Api>; tokens: Record<User, string>; anonymous: WebSession; session: Record<User, WebSession>; http: (role: Role, repo: string) => string; sshAs: (user: User) => NodeJS.ProcessEnv }): Actor {
  const user = ROLES[role];
  return {
    role, vault, owner: tools.as.alice,
    api: user ? tools.as[user] : new Client(),
    basic: user ? Client.withPassword(user, tools.tokens[user]) : new Client(),
    web: user ? tools.session[user] : tools.anonymous,
    http: tools.http(role, vault.repo),
    ssh: user && tools.sshAs(user),
  };
}
