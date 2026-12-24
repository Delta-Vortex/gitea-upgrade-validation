import fs from 'node:fs';
import path from 'node:path';
import { runDirectory } from '../environment/config.ts';
import type { RunnerIdentity } from '../support/runner.ts';

/** Synthetic accounts. They only exist inside the throwaway installation of one run. */
export const PASSWORD = 'Synthetic-Pass-2026!';
export const users = {
  root: 'site administrator',
  alice: 'owner of the organization and of most repositories',
  bob: 'developer: write access through a team, read access as a collaborator',
  carol: 'reader: read access through a team',
  wendy: 'technical writer: access to wikis only',
  dave: 'no access to anything private',
} as const;
export type User = keyof typeof users;

/** What the seed created and the tests need again later: tokens, keys and IDs. */
export interface Credentials {
  tokens: Record<User, string>;
  /** A token of alice that may only read repositories. */
  readOnlyToken: string;
  runner: RunnerIdentity;
  hookSecret: string;
  actionsSecret: string;
  carryover: { pull: number; issue: number };
}

// Not part of the uploaded results.
export const privateDirectory = () => runDirectory('private');
export const sshKey = (name: 'bob' | 'wendy' | 'deploy') => path.join(privateDirectory(), `id_${name}`);
const file = () => path.join(privateDirectory(), 'credentials.json');

export function saveCredentials(credentials: Credentials): void {
  fs.mkdirSync(privateDirectory(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(credentials, null, 2));
}

export function credentials(): Credentials {
  return JSON.parse(fs.readFileSync(file(), 'utf8')) as Credentials;
}
