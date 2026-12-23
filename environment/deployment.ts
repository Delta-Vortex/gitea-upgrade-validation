import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { run, tryRun, waitFor, type Result } from '../support/process.ts';
import { baseURL, config, root } from './config.ts';

const project = process.env.COMPOSE_PROJECT || 'gitea-upgrade';

function composeEnv(version: string): NodeJS.ProcessEnv {
  return {
    GITEA_VERSION: version,
    HTTP_PORT: String(config.httpPort),
    SSH_PORT: String(config.sshPort),
    SMTP_PORT: String(config.smtpPort),
  };
}

const composeArgs = (args: string[]) => ['compose', '-p', project, '-f', path.join(root, 'compose.yaml'), ...args];

/** Docker Compose with the given Gitea version. */
export async function compose(version: string, args: string[], options: Parameters<typeof run>[2] = {}): Promise<string> {
  return run('docker', composeArgs(args), { ...options, env: composeEnv(version) });
}

/** A shell script on the data volume, in a container of its own. Works while Gitea is stopped. */
export async function onVolume(version: string, script: string, options: Parameters<typeof run>[2] = {}, user = 'root'): Promise<string> {
  return compose(version, ['run', '--rm', '-T', '--no-deps', '--user', user, '--entrypoint', 'sh', 'gitea', '-c', script], options);
}

export async function giteaCommand(version: string, args: string[]): Promise<Result> {
  return tryRun('docker', composeArgs(['exec', '-T', '--user', 'git', 'gitea', 'gitea', ...args]), { env: composeEnv(version) });
}

export async function sql(query: string): Promise<string> {
  const args = ['exec', '-T', 'db', 'psql', '-X', '-q', '-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-U', 'gitea', '-d', 'gitea', '-f', '-'];
  return (await compose(config.currentVersion, args, { input: query })).trimEnd();
}

export async function pull(version: string): Promise<void> {
  // An image that only exists on this machine cannot be pulled.
  const image = `${process.env.GITEA_IMAGE || 'gitea/gitea'}:${version}`;
  if ((await tryRun('docker', ['image', 'inspect', image])).code !== 0) await compose(version, ['pull', '-q', 'gitea']);
}

/** Starts Gitea in this version and waits until it answers with exactly this version. */
export async function start(version: string): Promise<void> {
  await compose(version, ['up', '-d', '--quiet-pull', 'gitea']);
  await waitForVersion(version);
}

async function waitForVersion(version: string): Promise<void> {
  try {
    await waitFor(`Gitea ${version} is ready`, async () => {
      const health = await fetch(`${baseURL}/api/healthz`, { signal: AbortSignal.timeout(3000) });
      if (health.status !== 200) throw new Error(`/api/healthz answered ${health.status}`);
      const body = (await (await fetch(`${baseURL}/api/v1/version`)).json()) as { version: string };
      if (body.version !== version) throw new Error(`version is ${body.version}`);
      return true;
    }, 300, 100);
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${(await logs(version)).split('\n').slice(-40).join('\n')}`);
  }
}

export async function stop(version: string): Promise<void> {
  await compose(version, ['stop', '-t', '60', 'gitea']);
}

export async function restart(version: string): Promise<void> {
  await stop(version);
  await start(version);
}

export async function logs(version: string): Promise<string> {
  return compose(version, ['logs', '--no-color', '--no-log-prefix', 'gitea']);
}

/** Removes the containers and all data. */
export async function destroy(): Promise<void> {
  await compose(config.currentVersion, ['down', '-v', '--remove-orphans', '-t', '30']);
}

const DATABASE_FILE = 'database.dump';
const FILES_FILE = 'files.tar.gz';

/** Cold backup: Gitea is stopped, so the database and the files belong together. */
export async function backup(directory: string): Promise<void> {
  const version = config.currentVersion;
  fs.mkdirSync(directory, { recursive: true });
  await stop(version);
  await compose(version, ['exec', '-T', 'db', 'pg_dump', '-U', 'gitea', '-d', 'gitea', '--format=custom'], {
    output: fs.createWriteStream(path.join(directory, DATABASE_FILE)),
  });
  await onVolume(version, 'tar -czf - -C /data .', { output: fs.createWriteStream(path.join(directory, FILES_FILE)) });
  const files = await Promise.all([DATABASE_FILE, FILES_FILE].map(async (name) => `${await sha256(path.join(directory, name))}  ${name}`));
  fs.writeFileSync(path.join(directory, 'SHA256SUMS'), files.join('\n') + '\n');
}

/**
 * Restores a backup into an empty installation. The database and the files are both replaced: Gitea
 * does not start on the database of a newer version. Gitea is not started here, so the restored data
 * can be compared before the application touches it.
 */
export async function restore(directory: string): Promise<void> {
  const version = config.currentVersion;
  for (const line of fs.readFileSync(path.join(directory, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const [expected, name] = line.split('  ');
    if ((await sha256(path.join(directory, name))) !== expected) throw new Error(`The backup file ${name} is damaged`);
  }
  await destroy();
  await compose(version, ['up', '-d', '--wait', 'db']);
  await compose(version, ['exec', '-T', 'db', 'pg_restore', '-U', 'gitea', '-d', 'gitea', '--exit-on-error', '--single-transaction'], {
    input: fs.createReadStream(path.join(directory, DATABASE_FILE)),
  });
  await onVolume(version, 'tar -xzpf - -C /data', { input: fs.createReadStream(path.join(directory, FILES_FILE)) });
}

/** Tries to run a version on the current data and reports whether it became ready. */
export async function attemptStart(version: string, seconds: number): Promise<{ ready: boolean; log: string }> {
  const since = new Date().toISOString();
  await compose(version, ['up', '-d', 'gitea']);
  const deadline = Date.now() + seconds * 1000;
  let ready = false;
  while (!ready && Date.now() < deadline) {
    ready = await fetch(`${baseURL}/api/healthz`, { signal: AbortSignal.timeout(2000) }).then((r) => r.status === 200, () => false);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { ready, log: await compose(version, ['logs', '--no-color', '--no-log-prefix', '--since', since, 'gitea']) };
}

export async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
