import fs from 'node:fs';
import { runDirectory } from './config.ts';

export type Step =
  | 'backup' | 'image download' | 'upgrade' | 'verification' | 'restart'
  | 'restore' | 'start after restore' | 'verification after restore';

const file = () => runDirectory('durations.json');
const all = () => (fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), 'utf8')) : {}) as Partial<Record<Step, number>>;

/** Runs a step of the procedure and records how many seconds it took. */
export async function timed(step: Step, action: () => Promise<void>): Promise<void> {
  const start = performance.now();
  await action();
  const seconds = Math.round((performance.now() - start) / 10) / 100;
  fs.writeFileSync(file(), JSON.stringify({ ...all(), [step]: seconds }, null, 2) + '\n');
  console.log(`  ${step}: ${seconds} s`);
}

export function durations(step: Step): number {
  const seconds = all()[step];
  if (seconds === undefined) throw new Error(`The duration of "${step}" was not recorded`);
  return seconds;
}

export const recordedDurations = all;
