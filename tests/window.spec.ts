import { config } from '../environment/config.ts';
import { durations } from '../environment/durations.ts';
import { expect, test } from '../support/fixtures.ts';

const limit = config.maintenanceWindowMinutes * 60;
const total = (...steps: Parameters<typeof durations>[0][]) => steps.reduce((sum, step) => sum + durations(step), 0);

test('WIN-01 backup, upgrade and verification fit into the maintenance window', () => {
  expect(total('backup', 'upgrade', 'verification')).toBeLessThan(limit);
});

test('WIN-02 a failed upgrade with a complete rollback also fits', () => {
  expect(total('backup', 'upgrade', 'verification', 'restore', 'start after restore', 'verification after restore')).toBeLessThan(limit);
});
