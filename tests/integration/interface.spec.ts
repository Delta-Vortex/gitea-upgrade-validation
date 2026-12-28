import { expect, issues, receiverUrl, test } from '../../support/integration.ts';
import { waitFor } from '../../support/process.ts';

test.describe('Web interface', () => {
  test('WEB-01 a webhook created in the browser delivers the chosen events', { tag: ['@INT-008', '@INT-001'] }, async ({ as, pageAs, receiver, repo }) => {
    const path = `/browser-${process.pid}`;
    const page = await pageAs('alice', `/${repo}/settings/hooks/gitea/new`);
    await page.locator('input[name=payload_url]').fill(receiverUrl(path));
    await page.locator('input[name=secret]').fill('synthetic-secret');
    await page.locator('input[name=events][value=choose_events]').check({ force: true });
    await page.locator('input[name=push]').uncheck({ force: true });
    for (const name of ['issues', 'issue_comment']) await page.locator(`input[name=${name}]`).check({ force: true });
    await page.getByRole('button', { name: 'Add Webhook' }).click();
    await expect(page).toHaveURL(/settings\/hooks$/);

    const [hook] = await as.alice.ok('GET', `/repos/${repo}/hooks`);
    expect(hook.events.sort()).toEqual(['issue_comment', 'issues']);
    const on = issues(as.alice, repo);
    const { number } = await on.create();
    await on.edit(number, { assignees: ['alice'] }); // not chosen
    await on.comment(number, 'Hello');
    await expect.poll(() => receiver.received(path).map((d) => d.eventType), { timeout: 20_000 }).toEqual(['issues', 'issue_comment']);

    // Saving the page again keeps the settings, unlike an edit through the API (BUG-016).
    await page.goto(`/${repo}/settings/hooks/${hook.id}`);
    await page.getByRole('button', { name: 'Update Webhook' }).click();
    await expect(page.locator('.flash-success')).toBeVisible();
    const [after] = await as.alice.ok('GET', `/repos/${repo}/hooks`);
    expect(after.events.sort()).toEqual(['issue_comment', 'issues']);
  });

  test('WEB-02 the history shows a failed delivery, its reason and a replay button that works', { tag: '@INT-005' }, async ({ as, newHook, pageAs, receiver, repo }) => {
    const hook = await newHook();
    receiver.answer(hook.path, { status: 503 });
    await issues(as.alice, repo).create();
    const [{ uuid }] = await waitFor('the failure', async () => {
      const rows = await hook.status();
      return rows[0]?.outcome === 'failed' && rows;
    });
    const page = await pageAs('alice', hook.page);
    const entry = page.locator('.item').filter({ has: page.getByRole('button', { name: uuid }) });
    await expect(entry.locator('.octicon-alert')).toBeVisible();
    await page.getByRole('button', { name: uuid }).click();
    await entry.locator('a.item', { hasText: 'Response' }).click();
    await expect(entry.locator('.ui.label', { hasText: '503' })).toBeVisible();
    await expect(entry.locator('.webhook-info', { hasText: 'answer of the test receiver' })).toBeVisible();

    receiver.answer(hook.path);
    await entry.locator('form[action*=replay] button').click();
    await hook.waitFor(2);
    await hook.settled();
    await page.reload();
    await expect(page.locator('.octicon-check')).toHaveCount(1); // the replay is a new entry
    await expect(page.locator('.octicon-alert')).toHaveCount(1); // the failure stays in the history
  });
});
