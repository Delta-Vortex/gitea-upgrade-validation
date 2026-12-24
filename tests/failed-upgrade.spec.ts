import fs from 'node:fs';
import { runDirectory } from '../environment/config.ts';
import { sql } from '../environment/deployment.ts';
import { readOutcome } from '../environment/outcome.ts';
import { recorded } from '../environment/recorder.ts';
import { expect, test } from '../support/fixtures.ts';

/**
 * Proves that the recovery started from a real failure: without these tests, a scenario in which the
 * upgrade succeeds by accident would look like a successful recovery.
 */

test('FAIL-01 the new version did not start, because of the failed migration', () => {
  expect(readOutcome('recovered').failure).toMatch(/does not start: .*\[F\]/);
  expect(fs.readFileSync(runDirectory('logs', 'failed-upgrade.log'), 'utf8')).toContain('cannot alter type of a column used by a view or rule');
});

test('FAIL-02 the failure left a partly migrated database', () => {
  const before = Number(recorded('before-failure', 'database').schema['database version']);
  const { databaseVersion, treePathLength } = readOutcome('recovered');
  // The first migration of 1.25 was finished, the second one was not.
  expect(Number(databaseVersion)).toBe(before + 1);
  expect(treePathLength).toBe('255');
});

test('FAIL-03 the recovered installation contains nothing of the failed attempt', async () => {
  expect(await sql(`select count(*) from pg_views where viewname = 'synthetic_report'`)).toBe('0');
  expect(await sql('select version from version')).toBe(recorded('before-failure', 'database').schema['database version']);
});
