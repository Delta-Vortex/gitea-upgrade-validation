import type { User } from '../../seed/accounts.ts';
import { expect, ISSUE, test, ui } from '../../support/acceptance.ts';
import { upload } from '../../support/api.ts';

const SECRET = 'confidential-detail';

test.describe('Private issues', { tag: '@UAT-004' }, () => {
  for (const user of [undefined, 'dave'] as (User | undefined)[]) {
    test(`${user ? 'a user without access' : 'an anonymous visitor'} gets nothing`, async ({ as, desk, pageAs }) => {
      const base = `/${desk.repo}`;
      const issue = `/repos/${desk.repo}/issues/${desk.issue}`;
      await as.alice.ok('POST', `${issue}/comments`, { body: SECRET });
      const file = await (await as.alice.raw('POST', `/api/v1${issue}/assets?name=secret.txt`, upload('secret.txt', SECRET))).json() as { uuid: string };

      const page = await pageAs(user, `${base}/issues/${desk.issue}`);
      await expect(page.locator('body')).toContainText('404 Not Found');
      await expect(page.locator('body')).not.toContainText(ISSUE);

      const paths = [
        base, `${base}/issues`, `${base}/issues?q=Export`, `${base}/issues/${desk.issue}`, `${base}/issues/${desk.issue}/attachments`,
        `${base}/issues/${desk.issue}/content-history/overview`, `${base}/issues/new`, `${base}/issues/suggestions?q=Ex`, `${base}/issues/posters`,
        `${base}/labels`, `${base}/milestones`, `${base}/activity`, `${base}.rss`, `/attachments/${file.uuid}`, `${base}/attachments/${file.uuid}`,
        `/api/v1${issue}`, `/api/v1${issue}/comments`, `/api/v1/repos/${desk.repo}/issues`,
      ];
      const answers: Record<string, string> = {};
      for (const path of paths) {
        const response = await page.request.get(path, { maxRedirects: 0 });
        const text = await response.text();
        const open = response.ok() || text.includes(ISSUE) || text.includes(SECRET);
        if (open) answers[path] = `${response.status()} ${text.slice(0, 80)}`;
      }
      expect(answers, 'addresses that answered with content').toEqual({});

      // Lists that are open to everybody must not mention the issue.
      for (const path of ['/explore/repos?q=acceptance', '/alice', `/api/v1/repos/issues/search?q=Export&limit=50`, ...(user ? ['/issues?type=all&q=Export', '/issues/search?q=Export'] : [])]) {
        const text = await (await page.request.get(path)).text();
        expect(text, path).not.toContain(`${desk.repo}`);
      }
    });
  }

  test('a user who loses the access loses the issues at once', async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/${desk.issue}`);
    await ui.editor(page).fill('Too late');
    await as.alice.ok('DELETE', `/repos/${desk.repo}/collaborators/carol`);
    await ui.comment(page).click();
    await expect(ui.toast(page)).toBeVisible();
    await expect(ui.editor(page)).toHaveValue('Too late');
    expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}/comments`)).toEqual([]);
    expect((await page.goto(`/${desk.repo}/issues/${desk.issue}`))?.status()).toBe(404);
  });
});
