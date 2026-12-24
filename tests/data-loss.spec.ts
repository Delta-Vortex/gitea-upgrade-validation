import { readOutcome } from '../environment/outcome.ts';
import { recorded } from '../environment/recorder.ts';
import { TEST_PREFIX } from '../seed/queries.ts';
import { expect, test } from '../support/fixtures.ts';

test('RB-06 everything created after the backup is gone', ({ stage }) => {
  // This is the price of a rollback, not a defect: docs/RUNBOOK.md.
  const { created, failure } = readOutcome(stage);
  test.skip(failure !== undefined, 'The upgrade failed unexpectedly, so nothing was created after the backup');
  expect(created.length).toBeGreaterThan(0);
  expect(created.every((name) => name.startsWith(TEST_PREFIX))).toBe(true);
  const restored = Object.keys(recorded(stage, 'files').repositories).map((path) => path.split('/')[1].replace(/\.git$/, ''));
  expect(created.filter((name) => restored.includes(name))).toEqual([]);
});
