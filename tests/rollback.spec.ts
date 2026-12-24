import { config } from '../environment/config.ts';
import { recorded } from '../environment/recorder.ts';
import { compare } from '../support/compare.ts';
import { expect, test } from '../support/fixtures.ts';

/**
 * Runs after every rollback: after a failed upgrade (`recovered`) and after a successful one that is
 * rejected (`rolled-back`).
 *
 * The restored data was recorded BEFORE Gitea was started on it, with psql and sha256sum. The
 * reference was recorded before the backup was made. Neither uses the backup files.
 */
const referenceOf = (stage: string) => (stage === 'recovered' ? 'before-failure' : 'before-upgrade');

test('RB-02 the restored database is identical: every row, column, index and sequence', ({ stage }) => {
  const before = recorded(referenceOf(stage), 'database');
  expect(Object.keys(before.rows).length).toBeGreaterThan(100);
  expect(compare(before, recorded(stage, 'database'))).toEqual({ differences: [], added: [] });
});

test('RB-03 the restored files are identical, with owner and permissions', ({ stage }) => {
  const before = recorded(referenceOf(stage), 'files').files;
  expect(Object.keys(before).length).toBeGreaterThan(100);
  expect(compare(before, recorded(stage, 'files').files)).toEqual({ differences: [], added: [] });
});

test('RB-04 every restored Git repository is sound and identical', ({ stage }) => {
  const after = recorded(stage, 'files').repositories;
  for (const [name, repository] of Object.entries(after)) expect(repository.fsck, name).toBe('ok');
  expect(after).toEqual(recorded(referenceOf(stage), 'files').repositories);
});

test('RB-05 the current version runs again and gives the same answers', async ({ as, stage }) => {
  expect((await as.root.get('/version')).body.version).toBe(config.currentVersion);
  expect(compare(recorded(referenceOf(stage), 'api'), recorded(stage, 'api'))).toEqual({ differences: [], added: [] });
});
