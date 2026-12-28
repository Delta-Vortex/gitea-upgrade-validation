import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Acceptance and accessibility tests of the issue workflow on an upgraded installation (QA-013).
 *
 * Usage: node scripts/accept.ts [--known-defects] [--keep] [arguments for Playwright]
 *
 * --known-defects  only the tests of confirmed defects. They fail while the defects exist
 * --keep           leaves the installation running at the end, e.g. for manual tests
 */
process.env.RUN_ID ||= `acceptance-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`;
process.env.TARGET_VERSION ||= '1.25.5'; // the version that QA-011 accepted
process.env.BULK_COMMENTS ||= '0';
process.env.BULK_MEGABYTES ||= '0';

// Imported after the variables are set.
const { config, root, runDirectory } = await import('../environment/config.ts');
const { destroy, logs, start, stop } = await import('../environment/deployment.ts');
const { seed } = await import('../seed/seed.ts');
const { MailServer } = await import('../support/receivers.ts');

const args = process.argv.slice(2);
const own = ['--known-defects', '--keep'];
const passed = args.filter((arg) => !own.includes(arg));
const PROJECTS = args.includes('--known-defects')
  ? ['known-defects']
  : ['chrome-desktop', 'firefox-desktop', 'chrome-android-emulated', 'safari-ios-emulated'];
const selection = passed.some((arg) => arg.startsWith('--project')) ? [] : PROJECTS.map((name) => `--project=${name}`);
let code = 1;

fs.rmSync(runDirectory(), { recursive: true, force: true });
fs.mkdirSync(runDirectory(), { recursive: true });
try {
  console.log(`=== Gitea ${config.currentVersion} with synthetic data, upgraded to ${config.targetVersion}`);
  await destroy();
  await start(config.currentVersion);
  const mail = new MailServer();
  await mail.start(config.smtpPort);
  await seed();
  await mail.stop();
  await stop(config.currentVersion);
  await start(config.targetVersion);

  const playwright = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
  code = spawnSync(process.execPath, [playwright, 'test', '--config', 'acceptance.config.ts', ...selection, ...passed], { cwd: root, stdio: 'inherit' }).status ?? 1;
} catch (error) {
  console.error(error);
} finally {
  await logs(config.targetVersion).then((text) => fs.writeFileSync(runDirectory('gitea.log'), text), () => {});
  if (!args.includes('--keep')) {
    await destroy();
    fs.rmSync(runDirectory('private'), { recursive: true, force: true });
  }
}
console.log(`\nResults: ${path.relative(root, runDirectory())}`);
process.exitCode = code;
