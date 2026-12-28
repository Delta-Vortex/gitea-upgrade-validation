import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Webhook integration tests with SQL reconciliation on an upgraded installation (QA-014).
 *
 * Usage: node scripts/integrate.ts [--known-defects] [--keep] [arguments for Playwright]
 *
 * --known-defects  only the tests of confirmed defects. They fail while the defects exist
 * --keep           leaves the installation running at the end, e.g. to use the SQL files by hand
 */
process.env.RUN_ID ||= `integration-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`;
process.env.TARGET_VERSION ||= '1.25.5'; // the version that QA-011 accepted
process.env.BULK_COMMENTS ||= '0';
process.env.BULK_MEGABYTES ||= '0';
process.env.COMPOSE_OVERRIDE = 'compose.integration.yaml';
process.env.WEBHOOK_WORKERS = '1';

// Imported after the variables are set.
const { config, root, runDirectory } = await import('../environment/config.ts');
const { destroy, logs, start, stop } = await import('../environment/deployment.ts');
const { seed } = await import('../seed/seed.ts');
const { MailServer } = await import('../support/receivers.ts');
const { createReadOnlyRole } = await import('../support/reconciliation.ts');

const args = process.argv.slice(2);
const own = ['--known-defects', '--keep'];
const passed = args.filter((arg) => !own.includes(arg));
/** Project and number of webhook workers. The same numbers are in integration.config.ts. */
const PROJECTS: [string, string][] = args.includes('--known-defects') ? [['known-defects', '1']] : [['one-worker', '1'], ['several-workers', '4']];
const playwright = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
const run = (command: string[], env: NodeJS.ProcessEnv = {}) =>
  spawnSync(process.execPath, [playwright, ...command], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1;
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
  await createReadOnlyRole();

  code = 0;
  for (const [project, workers] of PROJECTS) {
    console.log(`=== ${project}: ${workers} webhook worker(s)`);
    process.env.WEBHOOK_WORKERS = workers;
    await start(config.targetVersion); // creates the container again if the number has changed
    // Every project must pass. A project without a selected test is not a failure.
    code = Math.max(code, run(['test', '--config', 'integration.config.ts', `--project=${project}`, '--pass-with-no-tests', ...passed], { STEP: project }));
  }
  run(['merge-reports', '--config', 'integration-merge.config.ts', runDirectory('blob')]);
} catch (error) {
  console.error(error);
  code = 1;
} finally {
  await logs(config.targetVersion).then((text) => fs.writeFileSync(runDirectory('gitea.log'), text), () => {});
  fs.rmSync(runDirectory('blob'), { recursive: true, force: true });
  if (!args.includes('--keep')) {
    await destroy();
    fs.rmSync(runDirectory('private'), { recursive: true, force: true });
  }
}
console.log(`\nResults: ${path.relative(root, runDirectory())}`);
process.exitCode = code;
