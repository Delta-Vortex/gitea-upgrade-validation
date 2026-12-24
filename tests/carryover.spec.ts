import { expect, remote, test } from '../support/fixtures.ts';
import { remoteRefs } from '../support/git.ts';
import { waitFor } from '../support/process.ts';

/** Work that was open before the upgrade is finished after it. Runs once per copy of the data. */
const REPO = '/repos/acme/carryover';

test('CARRY-01 a pull request from before can be reviewed and merged', async ({ as, created }) => {
  const pull = `${REPO}/pulls/${created.carryover.pull}`;
  expect((await as.alice.ok('GET', pull)).state).toBe('open');
  await as.alice.ok('POST', `${pull}/reviews`, { event: 'APPROVED', body: 'Fine' });
  await waitFor('the pull request is mergeable', async () => (await as.alice.ok('GET', pull)).mergeable === true);
  expect((await as.bob.send('POST', `${pull}/merge`, { Do: 'merge' })).status).toBe(200);

  const merged = await as.alice.ok('GET', pull);
  expect(merged.merged).toBe(true);
  const refs = await remoteRefs(remote(created, 'alice', 'acme/carryover'));
  expect(refs['refs/heads/main']).toBe(merged.merge_commit_sha);
  expect((await as.bob.get(`${REPO}/contents/pending.txt`)).status).toBe(200);
});

test('CARRY-02 an issue from before can be answered and closed', async ({ as, created }) => {
  const issue = `${REPO}/issues/${created.carryover.issue}`;
  await as.bob.ok('POST', `${issue}/comments`, { body: 'Continued' });
  await as.alice.ok('PATCH', issue, { state: 'closed' });
  const now = await as.bob.ok('GET', issue);
  expect([now.state, now.comments, now.title]).toEqual(['closed', 1, 'Open before the upgrade']);
});
