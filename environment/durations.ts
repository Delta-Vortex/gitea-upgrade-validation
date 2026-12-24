import fs from 'node:fs';
import { runDirectory } from './config.ts';

/**
 * Two different things are measured:
 * - an operation: how long one step takes, e.g. the restore
 * - the downtime: the time on the clock since Gitea was shut down, without any interruption. It
 *   contains every operation, every test suite and everything in between.
 */
export interface Procedure {
  /** Operation, seconds and the downtime at its end. In the order of execution. */
  operations: { name: string; seconds: number; downtime: number }[];
  /** Decision to the downtime at which it was made. */
  decisions: Record<string, number>;
}

export type Scenario = 'failed upgrade' | 'upgrade and rollback';
export const RELEASE = 'release decision';
export const FAILURE = 'upgrade failure detected';
export const RESTORED = 'rollback confirmed';

const file = () => runDirectory('durations.json');
export const recordedDurations = () =>
  (fs.existsSync(file()) ? JSON.parse(fs.readFileSync(file(), 'utf8')) : {}) as Partial<Record<Scenario, Procedure>>;

const round = (milliseconds: number) => Math.round(milliseconds / 10) / 100;

/** The clock of one maintenance window. It starts when it is created and never stops. */
export class DowntimeClock {
  private readonly scenario: Scenario;
  private readonly start = performance.now();
  private readonly procedure: Procedure = { operations: [], decisions: {} };

  constructor(scenario: Scenario) {
    this.scenario = scenario;
  }

  /** Runs a step and records its duration, also when it fails. */
  async operation<T>(name: string, action: () => Promise<T> | T): Promise<T> {
    const start = performance.now();
    try {
      return await action();
    } finally {
      const seconds = round(performance.now() - start);
      this.procedure.operations.push({ name, seconds, downtime: this.elapsed() });
      this.save();
      console.log(`  ${name}: ${seconds} s`);
    }
  }

  decision(name: string): void {
    this.procedure.decisions[name] = this.elapsed();
    this.save();
    console.log(`  >> ${name} after ${this.procedure.decisions[name]} s of downtime`);
  }

  private elapsed(): number {
    return round(performance.now() - this.start);
  }

  private save(): void {
    fs.writeFileSync(file(), JSON.stringify({ ...recordedDurations(), [this.scenario]: this.procedure }, null, 2) + '\n');
  }
}
