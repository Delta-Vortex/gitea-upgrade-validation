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

// scripts/integrate.ts adds a second file with the settings of the webhook queue.
const files = ['compose.yaml', ...(process.env.COMPOSE_OVERRIDE ? [process.env.COMPOSE_OVERRIDE] : [])].flatMap((name) => ['-f', path.join(root, name)]);
const composeArgs = (args: string[]) => ['compose', '-p', project, ...files, ...args];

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

/**
 * Starts Gitea in this version and waits until it answers with exactly this version. Fails as soon
 * as Gitea gives up, e.g. because of a failed migration, or crashes.
 */
export async function start(version: string): Promise<void> {
  const since = new Date().toISOString();
  await compose(version, ['up', '-d', '--quiet-pull', 'gitea']);
  let checked = Date.now();
  let fatal: string | undefined;
  try {
    await waitFor(`Gitea ${version} is ready`, async () => {
      // Gitea repeats a failed migration ten times. The fatal message means that it has given up.
      if (Date.now() - checked > 1000) {
        fatal = (await logs(version, since)).split('\n').find((line) => line.includes('[F]'));
        // Without a message: the container ends when Gitea crashes.
        if (!fatal && !(await compose(version, ['ps', '-q', '--status', 'running', 'gitea'])).trim()) fatal = 'the container ended';
        checked = Date.now();
        if (fatal) return true;
      }
      const health = await fetch(`${baseURL}/api/healthz`, { signal: AbortSignal.timeout(3000) });
      if (health.status !== 200) throw new Error(`/api/healthz answered ${health.status}`);
      const body = (await (await fetch(`${baseURL}/api/v1/version`)).json()) as { version: string };
      if (body.version !== version) throw new Error(`version is ${body.version}`);
      return true;
    }, config.startTimeoutSeconds, 100);
  } catch (error) {
    throw new Error(`${(error as Error).message}\n${(await logs(version, since)).split('\n').slice(-40).join('\n')}`);
  }
  if (fatal) throw new Error(`Gitea ${version} does not start: ${fatal}`);
}

export async function stop(version: string): Promise<void> {
  await compose(version, ['stop', '-t', '60', 'gitea']);
}

/** Ends Gitea without a warning, like a crash or a power failure. */
export async function kill(version: string): Promise<void> {
  await compose(version, ['kill', 'gitea']);
}

export async function restart(version: string): Promise<void> {
  await stop(version);
  await start(version);
}

export async function logs(version: string, since = '2000-01-01T00:00:00Z'): Promise<string> {
  return compose(version, ['logs', '--no-color', '--no-log-prefix', '--since', since, 'gitea']);
}

/**
 * Makes the next migration of the comments fail for real: PostgreSQL refuses to change the type of a
 * column that a view uses. A view for reports, created by hand, is a realistic reason.
 */
export async function breakMigration(): Promise<void> {
  await sql('create view synthetic_report as select id, tree_path from comment');
}

/** Removes the containers and all data. */
export async function destroy(): Promise<void> {
  await compose(config.currentVersion, ['down', '-v', '--remove-orphans', '-t', '30']);
}

const DATABASE_FILE = 'database.dump';
const FILES_FILE = 'files.tar.gz';

/** Cold backup: Gitea must be stopped, so that the database and the files belong together. */
export async function backup(directory: string): Promise<void> {
  const version = config.currentVersion;
  fs.mkdirSync(directory, { recursive: true });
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

export async function sha256(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
