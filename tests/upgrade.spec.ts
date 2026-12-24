import fs from 'node:fs';
import { config, runDirectory } from '../environment/config.ts';
import { giteaCommand } from '../environment/deployment.ts';
import { recorded } from '../environment/recorder.ts';
import { compare } from '../support/compare.ts';
import { expect, test } from '../support/fixtures.ts';

/** The state was recorded directly after the first start of the new version, before any other test. */

test('UPG-01 the target version runs on a migrated database', async ({ as }) => {
  expect((await as.root.get('/version')).body.version).toBe(config.targetVersion);
  const before = Number(recorded('before-upgrade', 'database').schema['database version']);
  const after = Number(recorded('upgraded', 'database').schema['database version']);
  expect(after).toBeGreaterThan(before);
  const doctor = await giteaCommand(config.targetVersion, ['doctor', 'check', '--run', 'check-db-version', '--run', 'check-db-consistency']);
  expect(`${doctor.code}\n${doctor.stdout}${doctor.stderr}`).toMatch(/^0\n/);
  expect(doctor.stdout + doctor.stderr).not.toMatch(/\[[EWC]\]/);
});

test('UPG-02 no row in any table was lost, added or changed', () => {
  const before = recorded('before-upgrade', 'database');
  const after = recorded('upgraded', 'database');
  expect(Object.keys(before.rows).length).toBeGreaterThan(100);
  const { differences } = compare({ rows: before.rows, columns: before.columns }, { rows: after.rows, columns: after.columns });
  // The migration itself writes only its own version number.
  expect(differences.filter((d) => d.path !== '.columns.version.version')).toEqual([]);
});

test('UPG-03 the database schema changed only as documented in the migrations', () => {
  const { differences, added } = compare(recorded('before-upgrade', 'database').schema, recorded('upgraded', 'database').schema);
  expect(added).toEqual([]);
  // Migration 321 concerns MySQL only. Migration 322 extends the path of review comments.
  expect(differences.filter((d) => d.path !== '.database version')).toEqual([
    { path: '.column comment.tree_path', before: 'character varying 255 YES', after: 'character varying 4000 YES' },
  ]);
});

test('UPG-04 stored files are identical, with the same owner and permissions', () => {
  const before = recorded('before-upgrade', 'files').files;
  expect(Object.keys(before).length).toBeGreaterThan(100);
  const { differences, added } = compare(before, recorded('upgraded', 'files').files);
  expect({ differences, added }).toEqual({ differences: [], added: [] });
});

test('UPG-05 every Git repository is sound and has the same branches, tags and objects', () => {
  const before = recorded('before-upgrade', 'files').repositories;
  const after = recorded('upgraded', 'files').repositories;
  expect(Object.keys(before).length).toBeGreaterThanOrEqual(9);
  for (const [name, repository] of Object.entries(after)) expect(repository.fsck, name).toBe('ok');
  expect(after).toEqual(before);
});

test('UPG-06 the API gives the same answers to every user', async ({}, info) => {
  const { differences, added } = compare(recorded('before-upgrade', 'api'), recorded('upgraded', 'api'));
  const fields = [...new Set(added.map((path) => path.replace(/.*\./, '')))].sort().join(', ');
  info.annotations.push({ type: 'new API fields', description: fields || 'none' });
  expect(differences).toEqual([]);
});

test('UPG-07 the first start of the new version logged no error', () => {
  const log = fs.readFileSync(runDirectory('logs', 'upgrade.log'), 'utf8');
  expect(log).toContain(`Gitea version: ${config.targetVersion}`);
  expect(log.split('\n').filter((line) => /\[[EFC]\]|panic/.test(line))).toEqual([]);
});
