import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import { baseURL, runDirectory } from './environment/config.ts';
import type { IntegrationOptions } from './support/integration.ts';

/**
 * Webhook integration tests (QA-014). Separate from playwright.config.ts and acceptance.config.ts, so
 * that the suites of QA-011 and QA-013 run exactly as before. scripts/integrate.ts prepares the
 * installation with the right number of webhook workers and starts one project at a time.
 */
const KNOWN_DEFECTS = '**/integration-defects.spec.ts';

const projects = [
  { name: 'one-worker', testIgnore: KNOWN_DEFECTS, use: { webhookWorkers: 1 } },
  // What depends on parallel deliveries, and the reconciliation again.
  { name: 'several-workers', testMatch: ['**/ordering.spec.ts', '**/reconciliation.spec.ts', '**/mirror.spec.ts'], use: { webhookWorkers: 4 } },
  // Red while the defects exist (docs/integration/BUG-REPORTS.md).
  { name: 'known-defects', testMatch: KNOWN_DEFECTS, use: { webhookWorkers: 1 } },
] satisfies PlaywrightTestConfig<object, IntegrationOptions>['projects'];

export default defineConfig<object, IntegrationOptions>({
  testDir: './tests/integration',
  outputDir: runDirectory('artifacts', process.env.STEP || 'local'),
  forbidOnly: !!process.env.CI,
  workers: 1, // one installation and one webhook receiver
  retries: 0,
  timeout: 120_000,
  reporter: process.env.STEP
    ? [['list'], ['blob', { outputFile: runDirectory('blob', `${process.env.STEP}.zip`) }]]
    : [['list']],
  use: {
    baseURL,
    channel: 'chrome',
    locale: 'en-US',
    trace: 'off', // a trace would store tokens and passwords
    screenshot: 'only-on-failure',
  },
  projects,
});
