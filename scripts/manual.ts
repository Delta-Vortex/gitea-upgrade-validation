import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { baseURL, config, root } from '../environment/config.ts';
import { PASSWORD } from '../seed/accounts.ts';
import { Api } from '../support/api.ts';
import { waitFor } from '../support/process.ts';

/**
 * A small Gitea for tests by hand, on a computer without Docker. Usage: npm run manual
 *
 * It downloads the official release file once, checks its checksum and starts it with SQLite and
 * synthetic data. Only this computer can reach it. Every start begins with fresh data. The automated
 * tests do not use it: their installation is the one of scripts/accept.ts.
 */
const version = process.env.TARGET_VERSION || '1.25.5';
const platforms: Record<string, string> = {
  'win32-x64': 'windows-4.0-amd64.exe', 'linux-x64': 'linux-amd64', 'darwin-arm64': 'darwin-10.12-arm64', 'darwin-x64': 'darwin-10.12-amd64',
};
const platform = platforms[`${process.platform}-${process.arch}`];
if (!platform) throw new Error(`No Gitea release file is known for ${process.platform}-${process.arch}`);

const home = path.join(root, 'test-results', 'manual');
const data = path.join(home, 'data');
const name = `gitea-${version}-${platform}`;
const binary = path.join(home, name);
const ini = path.join(data, 'app.ini');
const env = { ...process.env, GITEA_WORK_DIR: data };

async function download(): Promise<void> {
  if (fs.existsSync(binary)) return;
  const address = `https://github.com/go-gitea/gitea/releases/download/v${version}/${name}`;
  console.log(`Downloading ${name} (about 115 MB)`);
  const [file, checksum] = await Promise.all([fetch(address), fetch(`${address}.sha256`)]);
  if (!file.ok || !file.body || !checksum.ok) throw new Error(`The download answered ${file.status} and ${checksum.status}`);
  const part = `${binary}.part`;
  await pipeline(Readable.fromWeb(file.body as Parameters<typeof Readable.fromWeb>[0]), fs.createWriteStream(part));
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(part)) hash.update(chunk as Buffer);
  if (hash.digest('hex') !== (await checksum.text()).split(' ')[0]) throw new Error('The checksum of the download is wrong');
  fs.chmodSync(part, 0o755);
  fs.renameSync(part, binary);
}

async function seed(): Promise<void> {
  const created = spawnSync(binary, ['admin', 'user', 'create', '--admin', '--username', 'root', '--password', PASSWORD, '--email', 'root@example.test', '--must-change-password=false', '--config', ini], { env, encoding: 'utf8' });
  if (created.status !== 0) throw new Error(`Administrator was not created: ${created.stderr}${created.stdout}`);
  const as = (user: string) => Api.withPassword(user, PASSWORD);
  for (const username of ['alice', 'bob', 'carol']) {
    await as('root').ok('POST', '/admin/users', { username, email: `${username}@example.test`, password: PASSWORD, full_name: `${username} (synthetic)`, must_change_password: false });
  }
  await as('alice').ok('POST', '/user/repos', { name: 'support-desk', private: true, auto_init: true, default_branch: 'main' });
  const repo = '/repos/alice/support-desk';
  await as('alice').ok('PUT', `${repo}/collaborators/bob`, { permission: 'write' });
  await as('alice').ok('PUT', `${repo}/collaborators/carol`, { permission: 'read' });
  for (const [label, color] of [['bug', '#d73a4a'], ['documentation', '#0075ca'], ['feature', '#a2eeef']]) await as('alice').ok('POST', `${repo}/labels`, { name: label, color });
  for (const title of ['Keyboard test', 'Small screen test', 'Screen reader test']) {
    await as('carol').ok('POST', `${repo}/issues`, { title, body: 'Steps:\n\n1. Open the report\n2. Select Export' });
  }
}

fs.mkdirSync(home, { recursive: true });
await download();
if (await fetch(baseURL).then(() => true, () => false)) throw new Error(`Port ${config.httpPort} is in use. Is another Gitea still running?`);
fs.rmSync(data, { recursive: true, force: true });
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(ini, `[server]
HTTP_ADDR = 127.0.0.1
HTTP_PORT = ${config.httpPort}
ROOT_URL = ${baseURL}/
DISABLE_SSH = true
[database]
DB_TYPE = sqlite3
PATH = ${path.join(data, 'gitea.db').replaceAll('\\', '/')}
[security]
INSTALL_LOCK = true
SECRET_KEY = synthetic-secret-key-for-manual-tests-only
[service]
DISABLE_REGISTRATION = true
[cron.update_checker]
ENABLED = false
[log]
LEVEL = warn
`);

const log = fs.openSync(path.join(home, 'gitea.log'), 'w');
const gitea = spawn(binary, ['web', '--config', ini], { env, stdio: ['ignore', log, log] });
let stopping = false;
gitea.on('exit', (code) => {
  if (!stopping) console.error(`Gitea ended with code ${code}. See test-results/manual/gitea.log`);
  process.exit(stopping ? 0 : 1);
});
const stop = () => { stopping = true; gitea.kill(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

try {
  await waitFor('Gitea is ready', async () => (await fetch(`${baseURL}/api/healthz`)).ok, 120);
  await seed();
  console.log(`
Gitea ${version} is ready: ${baseURL}/alice/support-desk/issues
User: bob
Password: ${PASSWORD}

Leave this window open. Ctrl+C stops Gitea.`);
} catch (error) {
  console.error(error);
  stop();
}
