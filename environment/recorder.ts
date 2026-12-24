import fs from 'node:fs';
import { runDirectory, versionAt, type Stage } from './config.ts';
import { onVolume, sql } from './deployment.ts';
import { credentials } from '../seed/accounts.ts';
import { queries, type Query } from '../seed/queries.ts';
import { Api, type Reply } from '../support/api.ts';

/** The database, read with psql and without Gitea. */
export interface DatabaseState {
  /** Table to number of rows. */
  rows: Record<string, number>;
  /** Table to column to checksum. The primary key is part of it, the order of the rows is not. */
  columns: Record<string, Record<string, string>>;
  /** Column types, indexes, constraints and sequence values. */
  schema: Record<string, string>;
}

/** The data volume, read with standard tools and without Gitea. */
export interface FilesState {
  /** Path to owner, permissions and SHA-256. */
  files: Record<string, string>;
  repositories: Record<string, { fsck: string; refs: Record<string, string>; objects: string }>;
}

/** Answers of the REST API: `<user> <path>` to the complete reply. */
export type ApiState = Record<string, Reply>;

interface States {
  database: DatabaseState;
  files: FilesState;
  api: ApiState;
}

const file = (stage: Stage, kind: string) => runDirectory('state', `${stage}.${kind}.json`);

export function recorded<K extends keyof States>(stage: Stage, kind: K): States[K] {
  return JSON.parse(fs.readFileSync(file(stage, kind), 'utf8')) as States[K];
}

function save<K extends keyof States>(stage: Stage, kind: K, state: States[K]): void {
  fs.mkdirSync(runDirectory('state'), { recursive: true });
  fs.writeFileSync(file(stage, kind), JSON.stringify(state, null, 1));
}

export async function recordDatabase(stage: Stage): Promise<void> {
  const list = (await sql(`
    select c.table_name, string_agg(c.column_name, ',' order by c.ordinal_position),
      (select string_agg(a.attname, ',' order by a.attnum) from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indisprimary and i.indrelid = format('%I.%I', c.table_schema, c.table_name)::regclass)
    from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where t.table_schema = 'public' and t.table_type = 'BASE TABLE' group by c.table_schema, c.table_name order by 1`))
    .split('\n').map((line) => line.split('\t'));

  const statements = list.map(([table, columns, key]) => {
    const id = key ? key.split(',').map((c) => `"${c}"::text`).join(` || ':' || `) : 't::text';
    const sums = columns.split(',').map((c) => `coalesce(sum(hashtextextended(${id} || '=' || coalesce("${c}"::text, '<null>'), 0)::numeric), 0)`);
    return `select '${table}', count(*), ${sums.join(', ')} from "${table}" t;`;
  });
  const state: DatabaseState = { rows: {}, columns: {}, schema: {} };
  for (const [index, line] of (await sql(statements.join('\n'))).split('\n').entries()) {
    const [table, count, ...sums] = line.split('\t');
    state.rows[table] = Number(count);
    state.columns[table] = Object.fromEntries(list[index][1].split(',').map((column, i) => [column, sums[i]]));
  }

  const schema = await sql(`
    select 'column ' || table_name || '.' || column_name, concat_ws(' ', data_type, character_maximum_length, is_nullable, column_default)
      from information_schema.columns where table_schema = 'public'
    union all select 'index ' || indexname, indexdef from pg_indexes where schemaname = 'public'
    union all select 'constraint ' || conrelid::regclass || '.' || conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
    union all select 'sequence ' || sequencename, coalesce(last_value::text, 'unused') from pg_sequences where schemaname = 'public'
    union all select 'database version', version::text from version
    order by 1`);
  state.schema = Object.fromEntries(schema.split('\n').map((line) => line.split('\t') as [string, string]));
  save(stage, 'database', state);
}

/** Logs, and what Gitea rebuilds by itself: queues, search indexes and its temporary files. */
const IGNORED_FILES = ['./gitea/log', './gitea/queues', './gitea/indexers', './gitea/tmp', './gitea/home'];

export async function recordFiles(stage: Stage): Promise<void> {
  const version = versionAt(stage);
  const prune = IGNORED_FILES.map((path) => `-path ${path}`).join(' -o ');
  const listing = await onVolume(version, `
    cd /data
    find . \\( ${prune} \\) -prune -o -type f -exec stat -c 'S %u:%g:%a %n' {} +
    find . \\( ${prune} \\) -prune -o -type f -exec sha256sum {} +`);
  const state: FilesState = { files: {}, repositories: {} };
  const owners: Record<string, string> = {};
  for (const line of listing.trimEnd().split('\n')) {
    const owner = /^S (\S+) (.*)$/.exec(line);
    if (owner) owners[owner[2]] = owner[1];
    else {
      const [, hash, path] = /^\\?([0-9a-f]{64}) [ *](.*)$/.exec(line) ?? [];
      if (!path) throw new Error(`Unexpected line in the list of files: ${line}`);
      state.files[path] = `${owners[path]} ${hash}`;
    }
  }

  const git = await onVolume(version, `
    export HOME=/tmp
    for repo in /data/git/repositories/*/*.git; do
      echo "REPO \${repo#/data/git/repositories/}"
      echo "HEAD $(git -C "$repo" symbolic-ref HEAD)"
      git -C "$repo" for-each-ref --format='REF %(refname) %(objectname)'
      echo "OBJECTS $(git -C "$repo" rev-list --objects --all | sort | sha256sum | cut -c1-64)"
      if out=$(git -C "$repo" fsck --full --strict --no-dangling --no-progress 2>&1); then echo "FSCK ok"; else echo "FSCK failed: $(echo "$out" | head -1)"; fi
    done`, {}, 'git');
  let current: FilesState['repositories'][string] | undefined;
  for (const line of git.trimEnd().split('\n')) {
    const [kind, name, value] = line.split(' ');
    if (kind === 'REPO') current = state.repositories[name] = { fsck: '', refs: {}, objects: '' };
    else if (kind === 'HEAD') current!.refs.HEAD = name;
    else if (kind === 'REF') current!.refs[name] = value;
    else if (kind === 'OBJECTS') current!.objects = name;
    else if (kind === 'FSCK') current!.fsck = line.slice(5);
  }
  save(stage, 'files', state);
}

/** Gitea reads these lists of people from the database without an order. */
const UNORDERED = /\/(subscribers|stargazers|collaborators|members|following)$/;
/** Gitea returns these lists of names in random order. */
const SETS = ['units', 'events'];

function sortSets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortSets);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, SETS.includes(key) && Array.isArray(v) ? [...v].sort() : sortSets(v)]));
}

export async function recordApi(stage: Stage): Promise<void> {
  const clients = Object.fromEntries(Object.entries(credentials().tokens).map(([user, token]) => [user, Api.withToken(token)]));
  const state: ApiState = {};
  const ask = async ({ as, path }: Query) => {
    const client = as === 'anonymous' ? new Api() : clients[as];
    const { status, body } = await client.get(path);
    // The texts of errors may change between versions, the status may not.
    const sorted = UNORDERED.test(path) && Array.isArray(body) ? [...body].sort((a, b) => a.id - b.id) : body;
    state[`${as} ${path}`] = { status, body: status < 400 ? sortSets(sorted) : null };
  };
  for (const query of await queries((path) => clients.alice.ok('GET', path))) await ask(query);
  save(stage, 'api', state);
}
