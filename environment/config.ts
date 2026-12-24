import path from 'node:path';

/** Settings of a validation run. Defaults are the versions in the ticket (QA-011). */
export const config = {
  currentVersion: process.env.CURRENT_VERSION || '1.24.7',
  targetVersion: process.env.TARGET_VERSION || '1.25.0',
  httpPort: Number(process.env.HTTP_PORT || 13000),
  sshPort: Number(process.env.SSH_PORT || 12222),
  smtpPort: Number(process.env.SMTP_PORT || 12525),
  webhookPort: Number(process.env.WEBHOOK_PORT || 12580),
  /** Extra data, so that the durations are not measured on an almost empty database. */
  bulkComments: Number(process.env.BULK_COMMENTS || 200_000),
  bulkMegabytes: Number(process.env.BULK_MEGABYTES || 100),
  /** A version that is not ready by then counts as failed. A large migration can need more. */
  startTimeoutSeconds: Number(process.env.START_TIMEOUT || 300),
  maintenanceWindowMinutes: 15,
};

export const root = path.resolve(import.meta.dirname, '..');
export const baseURL = `http://localhost:${config.httpPort}`;

/**
 * Points of a run at which the state is recorded or tested, in order. `before-failure` and
 * `before-upgrade` are the references for the comparison.
 */
export type Stage = 'baseline' | 'before-failure' | 'recovered' | 'before-upgrade' | 'upgraded' | 'before-restart' | 'restarted' | 'rolled-back';
const ON_TARGET: Stage[] = ['upgraded', 'before-restart', 'restarted'];

export function versionAt(stage: Stage): string {
  return ON_TARGET.includes(stage) ? config.targetVersion : config.currentVersion;
}

/** Results of this run. scripts/validate.ts sets RUN_ID for itself and for the test processes. */
export function runDirectory(...parts: string[]): string {
  const id = process.env.RUN_ID || 'local';
  if (!/^[\w.-]+$/.test(id)) throw new Error('RUN_ID may only contain letters, digits, ".", "-" and "_"');
  return path.join(root, 'test-results', id, ...parts);
}
