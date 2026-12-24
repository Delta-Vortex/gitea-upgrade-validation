import { spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface Result {
  code: number;
  stdout: string;
  stderr: string;
}

interface Options {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  input?: string | Readable;
  /** Receives the output instead of `stdout`, for large or binary output. */
  output?: Writable;
}

/** Runs a program without a shell and returns its result, also when it fails. */
export async function tryRun(command: string, args: string[], options: Options = {}): Promise<Result> {
  const child = spawn(command, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: 'pipe' });
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
  const exit = new Promise<number>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve(code ?? -1));
  });

  const streams: Promise<unknown>[] = [exit];
  if (options.output) streams.push(pipeline(child.stdout, options.output));
  else child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
  // A program may stop reading early. Its exit code tells whether that was a failure.
  child.stdin.on('error', () => {});
  if (options.input === undefined || typeof options.input === 'string') child.stdin.end(options.input);
  else streams.push(pipeline(options.input, child.stdin).catch(() => {}));

  await Promise.all(streams);
  return { code: await exit, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() };
}

/** Like tryRun(), but a failure is an error. */
export async function run(command: string, args: string[], options: Options = {}): Promise<string> {
  const result = await tryRun(command, args, options);
  if (result.code !== 0) {
    throw new Error(`"${command} ${args.slice(0, 6).join(' ')}" ended with ${result.code}:\n${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

/** Repeats a check until it returns a value. Fails after the time limit with the last error. */
export async function waitFor<T>(what: string, check: () => Promise<T | undefined | false>, seconds = 60, everyMs = 200): Promise<T> {
  const deadline = Date.now() + seconds * 1000;
  let last = '';
  while (true) {
    try {
      const value = await check();
      if (value !== undefined && value !== false) return value;
    } catch (error) {
      last = ` Last error: ${(error as Error).message}`;
    }
    if (Date.now() > deadline) throw new Error(`${what}: not reached within ${seconds} s.${last}`);
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}
