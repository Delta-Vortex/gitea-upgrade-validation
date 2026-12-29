import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../environment/config.ts';
import { run, tryRun, type Result } from './process.ts';

const isolated = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_ASKPASS: '',
  GIT_LFS_SKIP_SMUDGE: '1',
};

const author = (name: string, date?: string) => ({
  GIT_AUTHOR_NAME: name,
  GIT_AUTHOR_EMAIL: `${name}@example.test`,
  GIT_COMMITTER_NAME: name,
  GIT_COMMITTER_EMAIL: `${name}@example.test`,
  ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
});

export const httpUrl = (user: string, secret: string, repo: string) =>
  `http://${user}:${secret}@localhost:${config.httpPort}/${repo}.git`;
export const sshUrl = (repo: string) => `ssh://git@localhost:${config.sshPort}/${repo}.git`;

/** The person's own SSH and Git configuration is not used. Git for Windows understands /dev/null too. */
export function sshEnv(privateKey: string): NodeJS.ProcessEnv {
  const key = privateKey.replaceAll('\\', '/');
  return {
    GIT_SSH_COMMAND: `ssh -F none -i "${key}" -o IdentitiesOnly=yes -o IdentityAgent=none -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR`,
  };
}

/** Git without a working copy, e.g. `ls-remote`. */
export async function git(args: string[], env: NodeJS.ProcessEnv = {}, cwd?: string): Promise<Result> {
  return tryRun('git', args, { cwd, env: { ...isolated, ...env } });
}

/** Branches and tags of a remote repository: name to commit. */
export async function remoteRefs(url: string, env: NodeJS.ProcessEnv = {}): Promise<Record<string, string>> {
  const result = await git(['ls-remote', url], env);
  if (result.code !== 0) throw new Error(`ls-remote failed: ${result.stderr.trim()}`);
  return Object.fromEntries(result.stdout.trim().split('\n').filter(Boolean).map((line) => line.split('\t').reverse() as [string, string]));
}

/** A temporary working copy. */
export class WorkingCopy {
  readonly directory: string;
  private readonly env: NodeJS.ProcessEnv;

  private constructor(directory: string, env: NodeJS.ProcessEnv) {
    this.directory = directory;
    this.env = { ...isolated, ...env };
  }

  static async init(env: NodeJS.ProcessEnv = {}): Promise<WorkingCopy> {
    const copy = new WorkingCopy(fs.mkdtempSync(path.join(os.tmpdir(), 'gitea-uv-')), env);
    await copy.git('init', '-q', '-b', 'main');
    return copy;
  }

  static async clone(url: string, env: NodeJS.ProcessEnv = {}): Promise<WorkingCopy> {
    const copy = new WorkingCopy(fs.mkdtempSync(path.join(os.tmpdir(), 'gitea-uv-')), env);
    await copy.git('clone', '-q', url, '.');
    return copy;
  }

  async git(...args: string[]): Promise<string> {
    return (await run('git', ['-c', 'core.autocrlf=false', ...args], { cwd: this.directory, env: this.env })).trim();
  }

  /** Writes files and commits them. A fixed date makes the commit reproducible. */
  async commit(user: string, message: string, files: Record<string, string | Uint8Array>, date?: string): Promise<string> {
    for (const [name, content] of Object.entries(files)) this.write(name, content);
    await this.git('add', '-A');
    await run('git', ['-c', 'core.autocrlf=false', 'commit', '-q', '-m', message], {
      cwd: this.directory,
      env: { ...this.env, ...author(user, date) },
    });
    return this.git('rev-parse', 'HEAD');
  }

  async tag(user: string, name: string, message: string, date: string): Promise<void> {
    await run('git', ['tag', '-a', name, '-m', message], { cwd: this.directory, env: { ...this.env, ...author(user, date) } });
  }

  async push(url: string, ...refs: string[]): Promise<void> {
    await this.git('push', '-q', url, ...refs);
  }

  /** A push that may be refused. */
  async tryPush(url: string, ...refs: string[]): Promise<Result> {
    return git(['push', url, ...refs], this.env, this.directory);
  }

  /** A hook that Git runs on this side, e.g. to wait during a push. */
  hook(name: string, script: string): void {
    const file = path.join(this.directory, '.git', 'hooks', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  }

  read(name: string): string {
    return fs.readFileSync(path.join(this.directory, name), 'utf8');
  }

  has(name: string): boolean {
    return fs.existsSync(path.join(this.directory, name));
  }

  remove(): void {
    fs.rmSync(this.directory, { recursive: true, force: true, maxRetries: 3 });
  }

  private write(name: string, content: string | Uint8Array): void {
    const file = path.join(this.directory, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}
