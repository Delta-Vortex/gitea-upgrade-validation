import { defineConfig } from '@playwright/test';
import { baseURL, runDirectory } from './environment/config.ts';
import type { StageOptions } from './support/fixtures.ts';

/** Tests of what a user does with Gitea. The same tests run on every stage. */
const core = ['**/core.spec.ts', '**/browser.spec.ts'];

/**
 * Every project belongs to one stage of the validation. scripts/validate.ts prepares the stage and
 * then runs the project. Only the project `unit` can be started on its own.
 */
export default defineConfig<object, StageOptions>({
  testDir: './tests',
  outputDir: runDirectory('artifacts', process.env.STEP || 'unit'),
  forbidOnly: !!process.env.CI,
  workers: 1, // one installation, and one mail and webhook receiver
  retries: 0, // a flaky test must be visible, not hidden by a second attempt
  timeout: 120_000,
  reporter: process.env.STEP
    ? [['list'], ['blob', { outputFile: runDirectory('blob', `${process.env.STEP}.zip`) }]]
    : [['list']],
  use: {
    baseURL,
    channel: 'chrome', // the installed Chrome. GitHub's ubuntu-latest has one too
    trace: 'off', // a trace would store tokens and passwords
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'unit', testMatch: '**/*.unit.spec.ts' },
    { name: 'baseline', testMatch: ['**/seed.spec.ts', ...core], use: { stage: 'baseline' } },
    { name: 'recovered', testMatch: ['**/failed-upgrade.spec.ts', '**/rollback.spec.ts', ...core], use: { stage: 'recovered' } },
    { name: 'upgraded', testMatch: ['**/upgrade.spec.ts', '**/carryover.spec.ts', ...core], use: { stage: 'upgraded' } },
    { name: 'restarted', testMatch: ['**/restart.spec.ts', ...core], use: { stage: 'restarted' } },
    { name: 'rolled-back', testMatch: ['**/rollback.spec.ts', '**/data-loss.spec.ts', '**/carryover.spec.ts', ...core], use: { stage: 'rolled-back' } },
    // After the last maintenance window, so that it can judge the complete durations.
    { name: 'window', testMatch: '**/window.spec.ts', use: { stage: 'upgraded' } },
    // The defect tests also run before the upgrade. If they pass there, the upgrade causes the defect.
    { name: 'defects-before', testMatch: '**/known-defects.spec.ts', use: { stage: 'baseline' } },
    { name: 'defects-after', testMatch: '**/known-defects.spec.ts', use: { stage: 'upgraded' } },
  ],
});
