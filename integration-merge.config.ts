import { runDirectory } from './environment/config.ts';

/** One report for all projects of an integration run. */
export default {
  testDir: './tests/integration',
  reporter: [
    ['html', { open: 'never', outputFolder: runDirectory('report') }],
    ['junit', { outputFile: runDirectory('junit.xml') }],
    ['./reporters/acceptance.ts', { title: 'Webhook integration' }],
  ],
};
