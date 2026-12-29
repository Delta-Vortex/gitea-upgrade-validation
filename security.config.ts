import { defineConfig, devices } from '@playwright/test';
import { baseURL, runDirectory } from './environment/config.ts';

/**
 * Authorization tests (QA-015). Separate from the other configurations, so that the suites of QA-011,
 * QA-013 and QA-014 run exactly as before. scripts/authorize.ts prepares the installation and starts
 * this configuration.
 */
const KNOWN_DEFECTS = '**/security-defects.spec.ts';

export default defineConfig({
  testDir: './tests/security',
  outputDir: runDirectory('artifacts'),
  forbidOnly: !!process.env.CI,
  workers: 1, // one installation, and the state of the whole database is compared
  retries: 0,
  timeout: 120_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: runDirectory('report') }],
    ['junit', { outputFile: runDirectory('junit.xml') }],
    ['./reporters/acceptance.ts', { title: 'Authorization' }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    baseURL,
    locale: 'en-US',
    trace: 'off', // a trace would store tokens and passwords
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'authorization', testIgnore: KNOWN_DEFECTS },
    // Red while the defects exist (docs/security/BUG-REPORTS.md).
    { name: 'known-defects', testMatch: KNOWN_DEFECTS },
  ],
});
