import { baseURL } from '../environment/config.ts';
import { base64 } from './fixtures.ts';
import { upload } from './api.ts';
import type { Vault } from './security.ts';

const PREFIX = '/repos/{owner}/{repo}';

export interface Operation {
  method: string;
  /** Path of the API description, without the part for the repository. */
  path: string;
}

/** Every operation on a repository that the running version describes itself. New ones are included. */
export async function operations(): Promise<Operation[]> {
  const { paths } = (await (await fetch(`${baseURL}/swagger.v1.json`)).json()) as { paths: Record<string, Record<string, unknown>> };
  return Object.entries(paths).filter(([path]) => path === PREFIX || path.startsWith(`${PREFIX}/`)).flatMap(([path, methods]) =>
    Object.keys(methods).filter((method) => method !== 'parameters').map((method) => ({ method: method.toUpperCase(), path: path.slice(PREFIX.length) || '/' })));
}

/** The address with the objects of the vault. `repo` can be another name, e.g. of a missing repository. */
export function address({ method, path }: Operation, vault: Vault, repo = vault.repo): string {
  const id = [['/labels', vault.label], ['/milestones', vault.milestone], ['/hooks', vault.hook], ['/keys', vault.key], ['/comments', vault.comment], ['/releases', vault.release]]
    .find(([part]) => path.includes(part as string))?.[1] ?? 1;
  const values: Record<string, string | number> = {
    id, index: path.startsWith('/pulls') ? vault.pull : vault.issue, attachment_id: path.startsWith('/releases') ? vault.asset : vault.attachment.id,
    sha: vault.commit, ref: 'main', branch: method === 'GET' ? 'main' : 'other', filepath: method === 'POST' ? 'uv-new.txt' : 'secret.txt', archive: 'main.zip', basehead: 'main...change',
    base: 'main', head: 'change', diffType: 'diff', tag: 'v1', user: method === 'GET' ? 'carol' : 'alice', collaborator: 'bob', pageName: 'Home', name: path.startsWith('/branch_protections') ? 'uv-protected' : 'main', variablename: method === 'POST' ? 'UV_NEW' : 'REGION',
    secretname: 'KEY', topic: 'uv-topic', position: 1, team: 'writers', workflow_id: 'build.yml', run: 1, job_id: 1, runner_id: 1, artifact_id: 1,
  };
  return `/repos/${repo}${path === '/' ? '' : path.replace(/\{(.+?)\}/g, (_, name: string) => encodeURIComponent(values[name] ?? `unknown-${name}`))}`;
}

/** Valid content for operations that change something. A refusal must not come from wrong input. */
export function body({ method, path }: Operation, vault: Vault): unknown {
  const values: Record<string, unknown> = {
    'PATCH /': { description: 'changed', private: false },
    'PUT /actions/secrets/{secretname}': { data: 'changed' },
    'POST /actions/variables/{variablename}': { value: 'changed' },
    'PUT /actions/variables/{variablename}': { value: 'changed' },
    'POST /actions/workflows/{workflow_id}/dispatches': { ref: 'main' },
    'POST /avatar': { image: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
    'POST /branch_protections': { rule_name: 'uv-protected', enable_push: false },
    'POST /branches': { new_branch_name: 'uv-branch', old_ref_name: 'main' },
    'PATCH /branches/{branch}': { name: 'uv-renamed' },
    'PUT /collaborators/{collaborator}': { permission: 'admin' },
    'POST /contents': { branch: 'main', message: 'changed', files: [{ operation: 'create', path: 'uv-many.txt', content: base64('changed') }] },
    'POST /contents/{filepath}': { branch: 'change', message: 'changed', content: base64('changed') },
    'PUT /contents/{filepath}': { branch: 'main', message: 'changed', content: base64('changed'), sha: vault.fileSha },
    'DELETE /contents/{filepath}': { branch: 'change', message: 'changed', sha: vault.fileSha },
    'POST /diffpatch': { branch: 'main', message: 'changed', content: 'diff --git a/uv-patch.txt b/uv-patch.txt\nnew file mode 100644\n--- /dev/null\n+++ b/uv-patch.txt\n@@ -0,0 +1 @@\n+changed\n' },
    'POST /file-contents': { files: ['secret.txt'] },
    'POST /forks': { name: `fork-${vault.name}` },
    'POST /hooks': { type: 'gitea', active: true, events: ['push'], config: { url: 'http://host.docker.internal:1/uv', content_type: 'json' } },
    'PATCH /hooks/{id}': { active: true, events: ['push'] },
    'POST /issues': { title: 'uv issue' },
    'PATCH /issues/comments/{id}': { body: 'changed' },
    'POST /issues/comments/{id}/reactions': { content: 'heart' },
    'DELETE /issues/comments/{id}/reactions': { content: 'heart' },
    'PATCH /issues/{index}': { title: 'changed', state: 'closed' },
    'PATCH /issues/{index}/assets/{attachment_id}': { name: 'changed.txt' },
    'PATCH /issues/comments/{id}/assets/{attachment_id}': { name: 'changed.txt' },
    'PATCH /releases/{id}/assets/{attachment_id}': { name: 'changed.txt' },
    'POST /issues/{index}/blocks': { owner: 'alice', repo: vault.name, index: vault.pull },
    'DELETE /issues/{index}/blocks': { owner: 'alice', repo: vault.name, index: vault.pull },
    'POST /issues/{index}/dependencies': { owner: 'alice', repo: vault.name, index: vault.pull },
    'DELETE /issues/{index}/dependencies': { owner: 'alice', repo: vault.name, index: vault.pull },
    'POST /issues/{index}/comments': { body: 'uv comment' },
    'PATCH /issues/{index}/comments/{id}': { body: 'changed' },
    'POST /issues/{index}/deadline': { due_date: '2031-01-01T00:00:00Z' },
    'POST /issues/{index}/labels': { labels: [vault.label] },
    'PUT /issues/{index}/labels': { labels: [] },
    'PUT /issues/{index}/lock': { lock_reason: 'Resolved' },
    'POST /issues/{index}/reactions': { content: 'heart' },
    'DELETE /issues/{index}/reactions': { content: 'heart' },
    'POST /issues/{index}/times': { time: 60 },
    'POST /keys': { title: 'uv key', key: vault.unusedKey, read_only: false },
    'POST /labels': { name: 'uv label', color: '#00ff00' },
    'PATCH /labels/{id}': { name: 'changed' },
    'POST /merge-upstream': { branch: 'main' },
    'POST /milestones': { title: 'uv milestone' },
    'PATCH /milestones/{id}': { title: 'changed' },
    'POST /pulls': { head: 'main', base: 'change', title: 'uv pull' },
    'PATCH /pulls/{index}': { title: 'changed' },
    'POST /pulls/{index}/merge': { Do: 'merge' },
    'POST /pulls/{index}/requested_reviewers': { reviewers: ['bob'] },
    'DELETE /pulls/{index}/requested_reviewers': { reviewers: ['bob'] },
    'POST /pulls/{index}/reviews': { event: 'COMMENT', body: 'uv review' },
    'POST /push_mirrors': { remote_address: 'http://localhost:3000/alice/public-app.git', interval: '8h' },
    'POST /releases': { tag_name: 'uv-release', name: 'uv release' },
    'PATCH /releases/{id}': { name: 'changed' },
    'POST /statuses/{sha}': { state: 'failure', context: 'uv' },
    'POST /tag_protections': { name_pattern: 'uv-*', whitelist_usernames: ['alice'] },
    'POST /tags': { tag_name: 'uv-tag', target: 'main' },
    'PUT /topics': { topics: ['uv-topic'] },
    'POST /transfer': { new_owner: 'dave' },
    'POST /wiki/new': { title: 'uv page', content_base64: base64('changed') },
    'PATCH /wiki/page/{pageName}': { title: 'Home', content_base64: base64('changed') },
  };
  if (method === 'POST' && path.endsWith('/assets')) return upload('uv.txt', 'changed');
  return values[`${method} ${path}`] ?? (method === 'GET' ? undefined : {});
}
