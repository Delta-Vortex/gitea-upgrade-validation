import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { config, root, runDirectory, type Stage } from '../environment/config.ts';

/**
 * The complete validation. Usage: node scripts/validate.ts [--known-defects] [--keep]
 *
 * --known-defects  only the tests of confirmed defects, before and after the upgrade
 * --keep           leaves the installation running at the end
 */
process.env.RUN_ID ||= new Date().toISOString().slice(0, 19).replace(/\D/g, '');

// Imported after RUN_ID is set.
const { backup, breakMigration, destroy, logs, pull, restart, restore, sql, start, stop } = await import('../environment/deployment.ts');
const { recordApi, recordDatabase, recordFiles } = await import('../environment/recorder.ts');
const { DowntimeClock, FAILURE, RELEASE, RESTORED } = await import('../environment/durations.ts');
const { saveOutcome } = await import('../environment/outcome.ts');
const { seed } = await import('../seed/seed.ts');
const { TEST_PREFIX } = await import('../seed/queries.ts');
const { credentials } = await import('../seed/accounts.ts');
const { Api } = await import('../support/api.ts');
const { waitFor } = await import('../support/process.ts');
const { MailServer } = await import('../support/receivers.ts');

const { currentVersion: current, targetVersion: target } = config;
const onlyDefects = process.argv.includes('--known-defects');
const playwright = path.join(root, 'node_modules', '@playwright', 'test', 'cli.js');
let failed = false;

/** Comments (0) and reviews (22) count as comments of an issue. */
const WRONG_COUNTERS = `select count(*) from issue i
  where num_comments <> (select count(*) from comment c where c.issue_id = i.id and c.type in (0, 22))`;

function phase(title: string): void {
  console.log(`\n=== ${title}`);
}

/** Runs the tests of a stage. A failure does not stop the validation: the rollback must be tested anyway. */
function runTests(project: string): void {
  const result = spawnSync(process.execPath, [playwright, 'test', `--project=${project}`], { cwd: root, stdio: 'inherit', env: { ...process.env, STEP: project } });
  if (result.status !== 0) failed = true;
}

function save(name: string, content: string): void {
  const file = runDirectory(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** Restarts the installation in use. Afterwards nothing changes the data any more. */
async function settle(): Promise<void> {
  // At every start, Gitea corrects its counters in the background. The reference must not be
  // recorded before that is finished.
  await restart(current);
  await waitFor('the comment counters are correct', async () => (await sql(WRONG_COUNTERS)) === '0', 300);
}

/** What a rollback has to undo. */
async function describe(failure: string | undefined): Promise<Parameters<typeof saveOutcome>[1]> {
  const created = failure ? [] : (await Api.withToken(credentials().tokens.root).ok('GET', `/repos/search?q=${TEST_PREFIX}upgraded&limit=50`)).data.map((r: { name: string }) => r.name);
  const [databaseVersion, treePathLength] = (await sql(`select version from version;
    select character_maximum_length from information_schema.columns where table_name = 'comment' and column_name = 'tree_path'`)).split('\n');
  return { failure, databaseVersion, treePathLength, created };
}

/**
 * One maintenance window, from the shutdown to the confirmed rollback. The clock never stops.
 *
 * With `sabotage` the migration fails. An unexpected failure takes exactly the same way: every error
 * after the backup leads to the rollback.
 */
async function maintenance({ sabotage }: { sabotage: boolean }): Promise<{ upgraded: boolean }> {
  const reference = sabotage ? 'before-failure' : 'before-upgrade';
  const restored = sabotage ? 'recovered' : 'rolled-back';
  const directory = runDirectory('private', `backup-${reference}`);
  await settle();
  await recordApi(reference);

  phase(`Maintenance window: ${sabotage ? 'upgrade that fails, recovery' : 'upgrade, restart, rollback'}`);
  const clock = new DowntimeClock(sabotage ? 'failed upgrade' : 'upgrade and rollback');
  await clock.operation('shutdown', () => stop(current));
  await clock.operation('record reference', async () => {
    await recordDatabase(reference);
    await recordFiles(reference);
  });
  await clock.operation('backup', () => backup(directory));
  if (sabotage) await breakMigration();

  let failure: string | undefined;
  try {
    await clock.operation('upgrade', () => start(target));
    save('logs/upgrade.log', await logs(target));
    await clock.operation('record upgraded state', async () => {
      await recordDatabase('upgraded');
      await recordFiles('upgraded');
      await recordApi('upgraded');
    });
    await clock.operation('tests: upgraded', () => runTests('upgraded'));
    await clock.operation('restart with recording', async () => {
      await recordDatabase('before-restart');
      await recordApi('before-restart');
      await restart(target);
      await recordDatabase('restarted');
      await recordApi('restarted');
    });
    await clock.operation('tests: restarted', () => runTests('restarted'));
    clock.decision(RELEASE);
  } catch (error) {
    failure = (error as Error).message.split('\n')[0];
    if (!sabotage) failed = true;
    clock.decision(FAILURE);
    console.log(`  ${failure}`);
    save('logs/failed-upgrade.log', await logs(target));
  }

  phase(`Rollback to ${current}`);
  saveOutcome(restored, await describe(failure));
  await clock.operation('shutdown of the new version', () => stop(target));
  await clock.operation('restore', () => restore(directory));
  await clock.operation('record restored state', async () => {
    await recordDatabase(restored);
    await recordFiles(restored);
  });
  await clock.operation('start of the old version', () => start(current));
  await clock.operation('record API answers', () => recordApi(restored));
  await clock.operation(`tests: ${restored}`, () => runTests(restored));
  clock.decision(RESTORED);
  return { upgraded: failure === undefined };
}

async function validate(): Promise<void> {
  phase(`Existing installation: Gitea ${current} with synthetic data`);
  // Before every window: the download of an image is not part of the downtime.
  await pull(target);
  await destroy();
  await start(current);
  const mail = new MailServer();
  await mail.start(config.smtpPort);
  await seed();
  await mail.stop();

  if (onlyDefects) {
    runTests('defects-before');
    phase(`Upgrade to ${target}`);
    await stop(current);
    await start(target);
    runTests('defects-after');
    return;
  }

  runTests('baseline');
  await maintenance({ sabotage: true });
  // The recovered installation is upgraded again, this time without the obstacle.
  const { upgraded } = await maintenance({ sabotage: false });
  if (!upgraded) {
    console.log(`\nGitea ${target} did not start. The installation was recovered, see the stage "rolled-back".`);
    return;
  }

  phase(`Gitea ${current} on the database of ${target}`);
  await stop(current);
  await start(target);
  await stop(target);
  save('state/old-version-on-new-database.txt', await start(current).then(() => 'started', (error: Error) => error.message));
  runTests('window');
}

fs.rmSync(runDirectory(), { recursive: true, force: true });
fs.mkdirSync(runDirectory('blob'), { recursive: true });
fs.mkdirSync(runDirectory('state'), { recursive: true });
try {
  await validate();
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await logs(target).then((text) => save('logs/last.log', text), () => {});
  if (!process.argv.includes('--keep')) {
    await destroy();
    // The tokens and the backup are worthless without the installation.
    fs.rmSync(runDirectory('private'), { recursive: true, force: true });
  }
}
const merge = spawnSync(process.execPath, [playwright, 'merge-reports', '--config', 'merge.config.ts', runDirectory('blob')], { cwd: root, stdio: 'inherit' });
console.log(`\nResults: ${path.relative(root, runDirectory())}`);
process.exitCode = failed || merge.status !== 0 ? 1 : 0;
