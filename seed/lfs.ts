import { createHash } from 'node:crypto';
import { baseURL } from '../environment/config.ts';
import type { Api } from '../support/api.ts';

const TYPE = { Accept: 'application/vnd.git-lfs+json', 'Content-Type': 'application/vnd.git-lfs+json' };

export function lfsPointer(content: Uint8Array): { oid: string; text: string } {
  const oid = createHash('sha256').update(content).digest('hex');
  return { oid, text: `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${content.length}\n` };
}

async function batch(api: Api, repo: string, operation: 'upload' | 'download', oid: string, size: number): Promise<any> {
  const response = await api.raw('POST', `${baseURL}/${repo}.git/info/lfs/objects/batch`, { operation, transfers: ['basic'], objects: [{ oid, size }] }, TYPE);
  if (response.status !== 200) throw new Error(`LFS ${operation} answered ${response.status}`);
  return ((await response.json()) as any).objects[0];
}

/**
 * Uploads an object with the LFS protocol, so that no Git LFS installation is needed.
 * The LFS endpoints want basic authentication: use Api.withPassword(user, token).
 */
export async function lfsUpload(api: Api, repo: string, content: Uint8Array): Promise<string> {
  const { oid } = lfsPointer(content);
  const action = (await batch(api, repo, 'upload', oid, content.length)).actions?.upload;
  if (!action) throw new Error('LFS upload was not offered');
  const headers = new Headers({ ...action.header, 'Content-Type': 'application/octet-stream' });
  headers.delete('Transfer-Encoding'); // sent since 1.27, but fetch() decides about it itself
  const response = await fetch(action.href, { method: 'PUT', headers, body: content as BodyInit });
  if (!response.ok) throw new Error(`LFS upload answered ${response.status}`);
  return oid;
}

export async function lfsDownload(api: Api, repo: string, oid: string, size: number): Promise<Buffer> {
  const object = await batch(api, repo, 'download', oid, size);
  if (!object.actions?.download) throw new Error(`LFS object is not available: ${JSON.stringify(object.error)}`);
  const response = await fetch(object.actions.download.href, { headers: object.actions.download.header ?? {} });
  return Buffer.from(await response.arrayBuffer());
}
