import { reconcile } from '../../support/reconciliation.ts';
import { ui } from '../../support/acceptance.ts';
import { expect, issues, pause, test } from '../../support/integration.ts';

test.describe('Events', () => {
  test('EVT-01 every step of an issue sends its event, in order', { tag: '@INT-001' }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await on.edit(number, { title: 'Printer is on fire' });
    await on.edit(number, { body: 'It started to smoke' });
    const comment = await on.comment(number, 'Is it the one on floor 2?');
    await on.editComment(comment.id, 'Is it the one on floor 3?');
    await on.deleteComment(comment.id);
    await on.close(number);
    await on.reopen(number);
    await on.remove(number);
    await hook.waitFor(9);
    await pause(2); // more than expected would also be wrong
    expect(hook.log).toEqual([
      'issues opened', 'issues edited', 'issues edited', 'issue_comment created', 'issue_comment edited',
      'issue_comment deleted', 'issues closed', 'issues reopened', 'issues deleted',
    ]);
    const [, title, body, , edited] = hook.received.map((d) => d.payload);
    expect(title.changes).toMatchObject({ title: { from: 'Printer is offline' } });
    expect(body.changes).toMatchObject({ body: { from: 'Since this morning' } });
    expect(edited.changes).toMatchObject({ body: { from: 'Is it the one on floor 2?' } });
  });

  test('EVT-02 the web interface sends the same events', { tag: '@INT-001' }, async ({ newHook, pageAs, repo }) => {
    const hook = await newHook();
    const page = await pageAs('alice', `/${repo}/issues/new`);
    await ui.title(page).fill('Created in the browser');
    await ui.create(page).click();
    await expect(page).toHaveURL(/issues\/\d+$/);
    await ui.editor(page).fill('Closing with a comment');
    await ui.status(page).click();
    await expect(ui.state(page)).toHaveText(/Closed/);
    await ui.status(page).click();
    await expect(ui.state(page)).toHaveText(/Open/);
    await hook.waitFor(4);
    await pause(2);
    expect(hook.log).toEqual(['issues opened', 'issue_comment created', 'issues closed', 'issues reopened']);
  });

  test('EVT-03 labels, assignees and milestones have events of their own', { tag: '@INT-001' }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const label = await as.alice.ok('POST', `/repos/${repo}/labels`, { name: 'hardware', color: '#d73a4a' });
    const milestone = await as.alice.ok('POST', `/repos/${repo}/milestones`, { title: 'May' });
    const { number } = await on.create();
    await as.alice.ok('POST', `/repos/${repo}/issues/${number}/labels`, { labels: [label.id] });
    await on.edit(number, { assignees: ['alice'] });
    await on.edit(number, { milestone: milestone.id });
    await on.edit(number, { assignees: [] });
    await hook.waitFor(5);
    await pause(2);
    expect(hook.log).toEqual(['issues opened', 'issue_label label_updated', 'issue_assign assigned', 'issue_milestone milestoned', 'issue_assign unassigned']);
    // The general header is the same for all of them. Only X-Gitea-Event-Type tells them apart.
    expect(new Set(hook.received.map((d) => d.headers['x-gitea-event']))).toEqual(new Set(['issues']));
  });

  test('EVT-04 a commit that closes an issue sends the closed event with the commit', { tag: '@INT-001' }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const { number } = await issues(as.alice, repo).create();
    const { commit } = await as.alice.ok('POST', `/repos/${repo}/contents/fix.txt`, { branch: 'main', message: `Fixes #${number}`, content: 'Zml4' });
    await hook.waitFor(2);
    expect(hook.log).toEqual(['issues opened', 'issues closed']);
    expect(hook.received[1].payload).toMatchObject({ commit_id: commit.sha, issue: { state: 'closed' } });
  });

  test('EVT-05 closing a closed issue sends nothing', { tag: ['@INT-001', '@INT-007'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await on.close(number);
    await on.close(number);
    await on.comment(number, 'The end');
    await hook.waitFor(3);
    expect(hook.log).toEqual(['issues opened', 'issues closed', 'issue_comment created']);
  });

  test('EVT-06 due date, lock and pin change the issue without an event', { tag: ['@INT-001', '@INT-009'] }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await on.edit(number, { due_date: '2027-01-15T00:00:00Z' });
    await as.alice.ok('PUT', `/repos/${repo}/issues/${number}/lock`, { lock_reason: 'Resolved' });
    await as.alice.ok('POST', `/repos/${repo}/issues/${number}/pin`);
    await on.close(number); // comes last, so the others would have arrived before
    await hook.waitFor(2);
    expect(hook.log).toEqual(['issues opened', 'issues closed']);
    expect(await reconcile('03-activity-without-event', hook.id)).toEqual([
      { activity: 'due date added', records: 1 }, { activity: 'locked', records: 1 }, { activity: 'pinned', records: 1 },
    ]);
  });
});
