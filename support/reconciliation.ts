import fs from 'node:fs';
import path from 'node:path';
import { compose, sql } from '../environment/deployment.ts';
import { config, root } from '../environment/config.ts';
import { journalForSql, type Received } from './webhook-receiver.ts';

/** The files in sql/integration/. Each one contains a single SELECT and can also be used by hand. */
export type Query =
  | '01-payload-vs-records' | '02-activity-vs-events' | '03-activity-without-event' | '04-delivery-status'
  | '05-repeated-events' | '06-delivery-order' | '07-received-vs-records' | '08-mirror-vs-records';

export const READER = 'reconciler';

/**
 * A database user that can only read, and only the columns that the queries need. The secret and the
 * authorization header of the webhooks are not among them.
 */
export async function createReadOnlyRole(): Promise<void> {
  await compose(config.currentVersion, ['up', '-d', '--wait', 'db']);
  await sql(`
    drop role if exists ${READER};
    create role ${READER} login;
    alter role ${READER} set default_transaction_read_only = on;
    grant select on issue, comment, issue_content_history, repository, hook_task to ${READER};
    grant select (id, repo_id, url, events, is_active, last_status, created_unix) on webhook to ${READER};`);
}

/** Runs SQL as the read-only user. */
export async function readOnly(query: string): Promise<string> {
  const args = ['exec', '-T', 'db', 'psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', READER, '-d', 'gitea', '-f', '-'];
  return (await compose(config.targetVersion, args, { input: query })).trimEnd();
}

const quoted = (text: string) => `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;

/** Runs one of the reconciliation files and returns its rows. `from` is the start of the window of 02. */
export async function reconcile(query: Query, hook: number, received: Received[] = [], mirror: object[] = [], from = 0): Promise<any[]> {
  const text = fs.readFileSync(path.join(root, 'sql', 'integration', `${query}.sql`), 'utf8').trim().replace(/;$/, '');
  return JSON.parse(await readOnly(`
\\set hook_id ${hook}
\\set from ${from}
\\set received ${quoted(journalForSql(received))}
\\set mirror ${quoted(JSON.stringify(mirror))}
select coalesce(json_agg(result), '[]') from (
${text}
) result;`));
}
