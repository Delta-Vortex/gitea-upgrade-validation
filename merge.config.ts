import { runDirectory } from './environment/config.ts';

/** One report for all stages of a validation run. */
export default {
  testDir: './tests',
  reporter: [
    ['html', { open: 'never', outputFolder: runDirectory('report') }],
    ['junit', { outputFile: runDirectory('junit.xml') }],
    ['./reporters/summary.ts'],
  ],
};
