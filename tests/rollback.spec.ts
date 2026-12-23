import fs from 'node:fs';
import { config, runDirectory } from '../environment/config.ts';
import { recorded } from '../environment/recorder.ts';
import { TEST_PREFIX } from '../seed/queries.ts';
import { compare } from '../support/compare.ts';
import { expect, test } from '../support/fixtures.ts';

/**
 * The restored data was recorded BEFORE Gitea was started on it, with psql and sha256sum. The
 * reference was recorded before the backup was made. Neither uses the backup files.
 */

test('RB-01 the old version refuses the database of the new version', () => {
  const attempt = JSON.parse(fs.readFileSync(runDirectory('state', 'old-version-on-new-database.json'), 'utf8')) as { ready: boolean; log: string };
  expect(attempt.ready).toBe(false);
  expect(attempt.log).toContain('is for a newer Gitea');
});

test('RB-02 the restored database is identical: every row, column, index and sequence', () => {
  const before = recorded('baseline', 'database');
  expect(Object.keys(before.rows).length).toBeGreaterThan(100);
  expect(compare(before, recorded('rolled-back', 'database'))).toEqual({ differences: [], added: [] });
});

test('RB-03 the restored files are identical, with owner and permissions', () => {
  const before = recorded('baseline', 'files').files;
  expect(Object.keys(before).length).toBeGreaterThan(100);
  expect(compare(before, recorded('rolled-back', 'files').files)).toEqual({ differences: [], added: [] });
});

test('RB-04 every restored Git repository is sound and identical', () => {
  const after = recorded('rolled-back', 'files').repositories;
  for (const [name, repository] of Object.entries(after)) expect(repository.fsck, name).toBe('ok');
  expect(after).toEqual(recorded('baseline', 'files').repositories);
});

test('RB-05 the current version runs again and gives the same answers', async ({ as }) => {
  expect((await as.root.get('/version')).body.version).toBe(config.currentVersion);
  expect(compare(recorded('baseline', 'api'), recorded('rolled-back', 'api'))).toEqual({ differences: [], added: [] });
});

test('RB-06 everything created after the backup is gone', async () => {
  // This is the price of a rollback, not a defect: docs/RUNBOOK.md.
  const created = JSON.parse(fs.readFileSync(runDirectory('state', 'created-after-upgrade.json'), 'utf8')) as string[];
  expect(created.length).toBeGreaterThan(0);
  expect(created.every((name) => name.startsWith(TEST_PREFIX))).toBe(true);
  const restored = Object.keys(recorded('rolled-back', 'files').repositories).map((path) => path.split('/')[1].replace(/\.git$/, ''));
  expect(created.filter((name) => restored.includes(name))).toEqual([]);
});
