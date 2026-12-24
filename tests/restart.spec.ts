import { config } from '../environment/config.ts';
import { recorded } from '../environment/recorder.ts';
import { compare } from '../support/compare.ts';
import { expect, test } from '../support/fixtures.ts';

/** Recorded directly before and after the restart, without any test in between. */

test('RST-01 a restart of the new version changes nothing', async ({ as }) => {
  expect((await as.root.get('/version')).body.version).toBe(config.targetVersion);
  const before = recorded('before-restart', 'api');
  expect(Object.keys(before).length).toBeGreaterThan(300);
  expect(compare(before, recorded('restarted', 'api'))).toEqual({ differences: [], added: [] });
});

test('RST-02 the restart did not migrate the database again', () => {
  const structure = (schema: Record<string, string>) => Object.entries(schema).filter(([name]) => !name.startsWith('sequence '));
  expect(structure(recorded('restarted', 'database').schema)).toEqual(structure(recorded('before-restart', 'database').schema));
});
