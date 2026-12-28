import type { Page } from '@playwright/test';
import { choose, expect, sidebar, test, ui } from '../../support/acceptance.ts';

/**
 * Visible elements that are cut off at the left or right edge of the page. Elements inside a
 * container that scrolls, e.g. a wide table, do not count: WCAG 1.4.10 allows them.
 */
async function measure(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found: string[] = [];
    if (document.documentElement.scrollWidth > width) found.push(`the page is ${document.documentElement.scrollWidth} wide instead of ${width}`);
    for (const element of document.querySelectorAll('body *')) {
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const box = element.getBoundingClientRect();
      if (box.width < 2 || (box.right <= width + 1 && box.left >= -1)) continue;
      let parent = element.parentElement;
      while (parent && parent !== document.body && !/auto|scroll|hidden|clip/.test(getComputedStyle(parent).overflowX)) parent = parent.parentElement;
      if (!parent || parent === document.body) found.push(`${element.tagName.toLowerCase()}.${element.className} ${Math.round(box.left)} to ${Math.round(box.right)}`);
    }
    return found;
  });
}

/**
 * Gitea folds the tab bar of the repository shortly after the page is loaded. Until then, the page
 * is too wide. Only what is still cut off after five seconds counts.
 */
async function cutOff(page: Page): Promise<string[]> {
  let found = await measure(page);
  for (let attempt = 0; found.length > 0 && attempt < 50; attempt++) {
    await page.waitForTimeout(100);
    found = await measure(page);
  }
  return found;
}

const LONG = [
  `A word without a break: ${'z'.repeat(200)}`,
  `https://example.test/${'path/'.repeat(40)}`,
  `\`\`\`\n${'code '.repeat(60)}\n\`\`\``,
  `|${'column|'.repeat(14)}\n|${'---|'.repeat(14)}\n|${'value|'.repeat(14)}`,
].join('\n\n');

// 640 x 400 is what a window of 1280 x 800 has left at 200 % zoom.
for (const { name, viewport } of [
  { name: '320 CSS pixels', viewport: { width: 320, height: 640 } },
  { name: '200 % zoom of 1280 x 800', viewport: { width: 640, height: 400 } },
]) {
  test.describe(name, { tag: '@UAT-009' }, () => {
    test.use({ viewport });

    test('nothing is cut off, also with long content and open menus', async ({ as, desk, pageAs }) => {
      const { number } = await as.carol.ok('POST', `/repos/${desk.repo}/issues`, { title: 'W'.repeat(120), body: LONG });
      const page = await pageAs('bob', `/${desk.repo}/issues`);
      const checks: Record<string, string[]> = { list: await cutOff(page) };
      for (const filter of ['Label', 'Author', 'Type', 'Sort']) { // Assignee: BUG-006
        const menu = page.locator('.issue-list-toolbar-right .ui.dropdown').filter({ hasText: new RegExp(`^\\s*${filter}`) }).first();
        await menu.click();
        await expect(menu.locator(':scope > .menu')).toBeVisible();
        checks[`filter ${filter}`] = await cutOff(page);
        await page.keyboard.press('Escape');
        await expect(menu.locator(':scope > .menu')).toBeHidden();
      }
      await page.goto(`/${desk.repo}/issues/new`);
      checks['new issue'] = await cutOff(page);
      await page.goto(`/${desk.repo}/issues/${number}`);
      checks.issue = await cutOff(page);
      for (const name of ['Labels', 'Assignees'] as const) {
        await sidebar(page, name).opener.click();
        await expect(sidebar(page, name).menu).toBeVisible();
        checks[name] = await cutOff(page);
        await page.keyboard.press('Escape');
        await expect(sidebar(page, name).menu).toBeHidden();
      }
      await page.getByRole('button', { name: 'Navigation Menu' }).click();
      await expect(page.locator('#navbar').getByRole('link', { name: 'Milestones' })).toBeVisible();
      checks.navigation = await cutOff(page);
      expect(checks).toEqual(Object.fromEntries(Object.keys(checks).map((key) => [key, []])));
    });

    test('the workflow can be completed', async ({ as, desk, pageAs }) => {
      const page = await pageAs('bob', `/${desk.repo}/issues`);
      await page.getByRole('link', { name: 'New Issue' }).click();
      await ui.title(page).fill('Small window');
      await ui.create(page).click();
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Small window');
      await choose(page, 'Labels', 'bug');
      await choose(page, 'Assignees', 'bob');
      await ui.editor(page).fill('Done');
      await ui.comment(page).click();
      await expect(ui.comments(page).last()).toContainText('Done');
      await ui.status(page).click();
      await expect(ui.state(page)).toHaveText('Closed');
      expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues/2`)).toMatchObject({ state: 'closed', comments: 1, labels: [{ name: 'bug' }], assignees: [{ login: 'bob' }] });
    });
  });
}
