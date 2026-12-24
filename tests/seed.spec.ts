import { expect, test } from '../support/fixtures.ts';
import { sql } from '../environment/deployment.ts';
import { queries } from '../seed/queries.ts';

/**
 * A comparison of nothing with nothing would always pass. These tests prove that the installation
 * contains the data that the later stages compare.
 */
const FILLED_TABLES = [
  'access', 'access_token', 'action_run', 'action_run_job', 'action_runner', 'action_task', 'action_variable', 'attachment', 'branch',
  'collaboration', 'comment', 'commit_status', 'deploy_key', 'follow', 'issue', 'issue_assignees', 'issue_content_history', 'issue_dependency',
  'issue_label', 'issue_pin', 'label', 'lfs_meta_object', 'milestone', 'notification', 'oauth2_application', 'org_user', 'package_file',
  'protected_branch', 'protected_tag', 'public_key', 'pull_request', 'reaction', 'release', 'repo_redirect', 'repo_topic', 'repository', 'review',
  'secret', 'star', 'team', 'team_repo', 'team_unit', 'team_user', 'tracked_time', 'user', 'watch', 'webhook',
];

test('SEED-01 every kind of data that is compared exists', async () => {
  const counts = (await sql(FILLED_TABLES.map((t) => `select '${t}', count(*) from "${t}";`).join('\n'))).split('\n').map((l) => l.split('\t'));
  expect(counts).toHaveLength(FILLED_TABLES.length);
  expect(counts.filter(([, count]) => Number(count) === 0)).toEqual([]);
});

test('SEED-02 issues and pull requests have the intended states', async ({ as }) => {
  const list = await as.alice.ok('GET', '/repos/alice/public-app/issues?state=all&limit=50');
  const states = list.map((i: any) => `${i.pull_request ? 'pull' : 'issue'} ${i.pull_request?.merged ? 'merged' : i.state}: ${i.title}`).sort();
  expect(states).toEqual([
    'issue closed: Locked and closed',
    'issue open: Login fails with ünïcode 🚀',
    'issue open: Question from outside',
    'pull closed: Rejected change',
    'pull merged: Merged change',
    'pull open: Open change with a review',
    'pull open: Pull request from a fork',
  ]);
});

test('SEED-03 the recorded questions cover private, public and archived repositories', async ({ as }) => {
  const all = await queries((path) => as.alice.ok('GET', path));
  expect(all.length).toBeGreaterThan(300);
  expect((await as.alice.get('/repos/acme/archive')).body.archived).toBe(true);
});
