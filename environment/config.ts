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
  maintenanceWindowMinutes: 15,
};

export const root = path.resolve(import.meta.dirname, '..');
export const baseURL = `http://localhost:${config.httpPort}`;

export type Stage = 'baseline' | 'upgraded' | 'before-restart' | 'restarted' | 'rolled-back';

export function versionAt(stage: Stage): string {
  return stage === 'baseline' || stage === 'rolled-back' ? config.currentVersion : config.targetVersion;
}

/** Results of this run. scripts/validate.ts sets RUN_ID for itself and for the test processes. */
export function runDirectory(...parts: string[]): string {
  const id = process.env.RUN_ID || 'local';
  if (!/^[\w.-]+$/.test(id)) throw new Error('RUN_ID may only contain letters, digits, ".", "-" and "_"');
  return path.join(root, 'test-results', id, ...parts);
}
