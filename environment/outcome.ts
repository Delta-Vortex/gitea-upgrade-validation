import fs from 'node:fs';
import { runDirectory, type Stage } from './config.ts';

/** How the upgrade of one scenario ended, and what the rollback had to undo. */
export interface Outcome {
  /** Undefined if the new version started. */
  failure?: string;
  /** Version number and column length in the database at the moment of the rollback. */
  databaseVersion: string;
  treePathLength: string;
  /** Repositories created after the backup. */
  created: string[];
}

const file = (stage: Stage) => runDirectory('state', `${stage}.outcome.json`);

export function saveOutcome(stage: Stage, outcome: Outcome): void {
  fs.writeFileSync(file(stage), JSON.stringify(outcome, null, 2) + '\n');
}

export function readOutcome(stage: Stage): Outcome {
  return JSON.parse(fs.readFileSync(file(stage), 'utf8')) as Outcome;
}
