import fs from 'node:fs';
import { config, runDirectory } from '../environment/config.ts';
import { FAILURE, recordedDurations, RELEASE, RESTORED, type Scenario } from '../environment/durations.ts';
import { expect, test } from '../support/fixtures.ts';

const limit = config.maintenanceWindowMinutes * 60;

function procedure(scenario: Scenario) {
  const recorded = recordedDurations()[scenario];
  if (!recorded) throw new Error(`The scenario "${scenario}" was not measured`);
  return recorded;
}

test('RB-01 the old version refuses the database of the new version', () => {
  const error = fs.readFileSync(runDirectory('state', 'old-version-on-new-database.txt'), 'utf8');
  expect(error).toContain('does not start');
  expect(error).toContain('is for a newer Gitea');
});

test('WIN-01 from shutdown to the release decision', () => {
  const { decisions } = procedure('upgrade and rollback');
  expect(decisions[RELEASE]).toBeLessThan(limit);
});

test('WIN-02 from shutdown to a confirmed rollback after a completely verified upgrade', () => {
  const { decisions } = procedure('upgrade and rollback');
  expect(decisions[RESTORED]).toBeGreaterThan(decisions[RELEASE]);
  expect(decisions[RESTORED]).toBeLessThan(limit);
});

test('WIN-03 from shutdown to a confirmed recovery after a failed upgrade', () => {
  const { decisions } = procedure('failed upgrade');
  expect(decisions[RESTORED]).toBeGreaterThan(decisions[FAILURE]);
  expect(decisions[RESTORED]).toBeLessThan(limit);
});

test('WIN-04 the downtime is complete: it starts with the shutdown and contains the test suites', () => {
  for (const [scenario, suites] of [['upgrade and rollback', ['tests: upgraded', 'tests: restarted', 'tests: rolled-back']], ['failed upgrade', ['tests: recovered']]] as const) {
    const { operations, decisions } = procedure(scenario);
    const names = operations.map((o) => o.name);
    expect(names[0]).toBe('shutdown');
    expect(names).toEqual(expect.arrayContaining([...suites]));
    expect(names.at(-1)).toBe(suites.at(-1));
    // Nothing is left out: the operations cannot add up to more than the time on the clock.
    const sum = operations.reduce((total, o) => total + o.seconds, 0);
    expect(decisions[RESTORED]).toBeGreaterThanOrEqual(Math.floor(sum));
    expect(decisions[RESTORED] - sum).toBeLessThan(10);
  }
});
