import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import { baseURL, runDirectory } from './environment/config.ts';

/**
 * Acceptance and accessibility tests of the issue workflow (QA-013). Separate from
 * playwright.config.ts, so that the upgrade validation of QA-011 runs exactly as before.
 * scripts/accept.ts prepares the installation and starts this configuration.
 */
const chrome = { channel: 'chrome' }; // the installed Chrome, as in playwright.config.ts
const KNOWN_DEFECTS = '**/acceptance-defects.spec.ts';
const DESKTOP = { width: 1280, height: 800 };

const projects = [
  { name: 'chrome-desktop', testIgnore: KNOWN_DEFECTS, use: { ...devices['Desktop Chrome'], ...chrome, viewport: DESKTOP } },
  { name: 'firefox-desktop', testIgnore: [KNOWN_DEFECTS, '**/axe.spec.ts'], use: { ...devices['Desktop Firefox'], viewport: DESKTOP } },
  // Emulation: size, touch and user agent of a phone. Not a test on a real device.
  { name: 'chrome-android-emulated', testMatch: ['**/workflow.spec.ts', '**/validation.spec.ts', '**/reflow.spec.ts'], use: { ...devices['Pixel 7'], ...chrome } },
  { name: 'safari-ios-emulated', testMatch: ['**/workflow.spec.ts', '**/validation.spec.ts', '**/reflow.spec.ts'], use: { ...devices['iPhone 15'] } },
  // Red while the defects exist (docs/acceptance/BUG-REPORTS.md).
  { name: 'known-defects', testMatch: KNOWN_DEFECTS, use: { ...devices['Desktop Chrome'], ...chrome, viewport: DESKTOP } },
] satisfies PlaywrightTestConfig['projects'];

export default defineConfig({
  testDir: './tests/acceptance',
  outputDir: runDirectory('artifacts'),
  forbidOnly: !!process.env.CI,
  workers: 1, // one installation and one mail receiver
  retries: 0,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: runDirectory('report') }],
    ['junit', { outputFile: runDirectory('junit.xml') }],
    ['./reporters/acceptance.ts'],
  ],
  use: {
    baseURL,
    locale: 'en-US',
    trace: 'off', // a trace would store tokens and passwords
    screenshot: 'only-on-failure',
  },
  projects,
});
