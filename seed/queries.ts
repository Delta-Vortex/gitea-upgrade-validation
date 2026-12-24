import { users, type User } from './accounts.ts';

export interface Query {
  as: User | 'anonymous';
  path: string;
}

/** Everything the seed created, except what the tests change later (acme/carryover) and bulk data. */
export const REPOSITORIES = [
  'alice/public-app', 'alice/private-lib', 'alice/new-name', 'bob/public-app',
  'acme/service', 'acme/archive', 'acme/carryover', 'acme/bulk',
];
const DETAILED = REPOSITORIES.slice(0, 6);

/** Prefix of every repository created by a test. */
export const TEST_PREFIX = 'uv-';

/**
 * The questions asked before the upgrade, after it, after the restart and after the rollback.
 * `list` finds the numbers and names to ask about.
 */
export async function queries(list: (path: string) => Promise<any>): Promise<Query[]> {
  const all: Query[] = [];
  const everybody = [...(Object.keys(users) as User[]), 'anonymous' as const];

  // Access: the same repository as every user. The answer contains the user's permissions.
  for (const repo of [...REPOSITORIES, 'alice/old-name']) {
    for (const as of everybody) all.push({ as, path: `/repos/${repo}` });
  }
  for (const repo of ['alice/public-app', 'alice/private-lib', 'acme/service', 'acme/archive']) {
    for (const as of everybody) {
      all.push({ as, path: `/repos/${repo}/contents/README.md` }, { as, path: `/repos/${repo}/issues?type=issues&state=all&limit=50` }, { as, path: `/repos/${repo}/wiki/pages` });
    }
  }

  const asOwner = (path: string) => all.push({ as: 'alice', path });
  for (const user of Object.keys(users)) all.push({ as: 'root', path: `/users/${user}` });
  for (const user of Object.keys(users)) all.push({ as: 'root', path: `/users/${user}/keys` });
  for (const path of ['/user/settings', '/user/emails', '/user/applications/oauth2', '/orgs/acme', '/orgs/acme/members', '/orgs/acme/teams', '/users/bob/following', '/packages/alice', '/packages/alice/generic/tool/1.0.0/files']) asOwner(path);
  for (const { id } of await list('/orgs/acme/teams')) for (const part of ['', '/members', '/repos']) asOwner(`/teams/${id}${part}`);

  for (const name of DETAILED) {
    const repo = `/repos/${name}`;
    for (const part of ['branches', 'tags', 'commits?limit=50', 'labels', 'milestones?state=all', 'topics', 'releases', 'collaborators', 'subscribers', 'stargazers', 'forks', 'languages', 'issues/pinned', 'keys', 'hooks', 'branch_protections', 'tag_protections']) asOwner(`${repo}/${part}`);
    for (const branch of await list(`${repo}/branches`)) asOwner(`${repo}/git/trees/${branch.commit.id}?recursive=true`);
    for (const issue of await list(`${repo}/issues?state=all&limit=50`)) {
      const item = `${repo}/issues/${issue.number}`;
      for (const part of ['', '/timeline', '/comments', '/reactions', '/assets', '/dependencies', '/times', '/labels']) asOwner(item + part);
      if (issue.pull_request) for (const part of ['', '/reviews', '/files', '/commits']) asOwner(`${repo}/pulls/${issue.number}${part}`);
      if (issue.pull_request) for (const review of await list(`${repo}/pulls/${issue.number}/reviews`)) asOwner(`${repo}/pulls/${issue.number}/reviews/${review.id}/comments`);
    }
  }
  for (const page of ['Home', 'Übersicht and more', 'Setup/Linux']) asOwner(`/repos/alice/public-app/wiki/page/${encodeURIComponent(page)}`);
  for (const part of ['actions/secrets', 'actions/variables', 'actions/tasks']) asOwner(`/repos/acme/service/${part}`);
  return all;
}
