import { choose, expect, ISSUE, sidebar, test, ui } from '../../support/acceptance.ts';

// UAT-001 and UAT-002 with a pointer. The same tests run on desktop and on emulated phones (UAT-005).
test.describe('Workflow', { tag: '@UAT-005' }, () => {
  test('a contributor creates an issue, finds it and comments on it', { tag: '@UAT-001' }, async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues`);
    await page.getByRole('link', { name: 'New Issue' }).click();
    await ui.title(page).fill('Report is empty');
    await ui.editor(page).fill('The **report** has no rows.');
    await ui.create(page).click();
    await expect(page).toHaveURL(new RegExp(`/${desk.repo}/issues/2$`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Report is empty');
    await expect(ui.comments(page).first().locator('strong')).toHaveText('report');
    await expect(ui.state(page)).toHaveText('Open');

    await page.goto(`/${desk.repo}/issues`);
    await page.getByRole('link', { name: 'Report is empty' }).click();
    await ui.editor(page).fill('It also happens in March.');
    await ui.comment(page).click();
    await expect(ui.comments(page).last()).toContainText('It also happens in March.');

    // What Gitea stored, independent of the page.
    const issue = await as.alice.ok('GET', `/repos/${desk.repo}/issues/2`);
    expect(issue).toMatchObject({ title: 'Report is empty', body: 'The **report** has no rows.', state: 'open', user: { login: 'carol' } });
    const comments = await as.alice.ok('GET', `/repos/${desk.repo}/issues/2/comments`);
    expect(comments.map((c: { body: string }) => c.body)).toEqual(['It also happens in March.']);
  });

  test('a contributor cannot manage issues of others', { tag: '@UAT-002' }, async ({ as, desk, pageAs }) => {
    const { number, id } = await as.bob.ok('POST', `/repos/${desk.repo}/issues`, { title: 'Opened by bob' });
    const page = await pageAs('carol', `/${desk.repo}/issues/${number}`);
    await expect(ui.comment(page)).toBeVisible();
    await expect(ui.status(page)).toHaveCount(0);
    await expect(page.locator('#issue-title-edit-show')).toHaveCount(0);
    await expect(page.locator('.issue-sidebar-combo .ui.dropdown:not(.disabled)')).toHaveCount(0);

    // Hidden buttons are no protection: send the requests anyway.
    const token = await page.evaluate(() => (window as unknown as { config: { csrfToken: string } }).config.csrfToken);
    const post = async (path: string, form: Record<string, string>) =>
      (await page.request.post(`/${desk.repo}/issues${path}`, { form: { _csrf: token, ...form }, headers: { 'X-Csrf-Token': token } })).status();
    const label = (await as.alice.ok('GET', `/repos/${desk.repo}/labels`))[0].id;
    expect(await post(`/labels?issue_ids=${id}`, { action: 'attach', id: String(label) })).toBe(404);
    expect(await post(`/assignee?issue_ids=${id}`, { action: 'attach', id: '2' })).toBe(404);
    expect(await post(`/status?issue_ids=${id}`, { action: 'close' })).toBe(404);
    expect(await post(`/${number}/title`, { title: 'Changed' })).toBe(403);
    // This request is allowed, but only its comment may take effect.
    expect(await post(`/${number}/comments`, { status: 'close', content: 'Only a comment' })).toBe(200);
    expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues/${number}`)).toMatchObject({ state: 'open', title: 'Opened by bob', labels: [], assignees: null, comments: 1 });
  });

  test('a maintainer labels, assigns, closes and reopens an issue', { tag: '@UAT-002' }, async ({ as, desk, pageAs }) => {
    const stored = () => as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}`);
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(ISSUE);

    await choose(page, 'Labels', 'bug');
    await expect(sidebar(page, 'Labels').selected).toContainText('bug');
    await choose(page, 'Assignees', 'alice');
    await expect(sidebar(page, 'Assignees').selected).toContainText('alice');
    expect(await stored()).toMatchObject({ labels: [{ name: 'bug' }], assignees: [{ login: 'alice' }] });

    await expect(ui.status(page)).toHaveText('Close Issue');
    await ui.status(page).click();
    await expect(ui.state(page)).toHaveText('Closed');
    expect((await stored()).state).toBe('closed');

    await expect(ui.status(page)).toHaveText('Reopen');
    await ui.status(page).click();
    await expect(ui.state(page)).toHaveText('Open');
    expect((await stored()).state).toBe('open');
  });

  test('a maintainer removes a label and an assignee', { tag: '@UAT-002' }, async ({ as, desk, pageAs }) => {
    const labels = await as.alice.ok('GET', `/repos/${desk.repo}/labels`);
    await as.alice.ok('POST', `/repos/${desk.repo}/issues/${desk.issue}/labels`, { labels: labels.map((l: { id: number }) => l.id) });
    await as.alice.ok('PATCH', `/repos/${desk.repo}/issues/${desk.issue}`, { assignees: ['alice'] });
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    await choose(page, 'Labels', 'bug');
    await expect(sidebar(page, 'Labels').selected).not.toContainText('bug');
    await choose(page, 'Assignees', 'alice');
    await expect(sidebar(page, 'Assignees').selected).toContainText('No Assignees');
    expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}`)).toMatchObject({ labels: [{ name: 'feature' }], assignees: null });
  });
});
