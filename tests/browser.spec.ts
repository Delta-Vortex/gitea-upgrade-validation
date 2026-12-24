import type { Page } from '@playwright/test';
import { PASSWORD } from '../seed/accounts.ts';
import { expect, test } from '../support/fixtures.ts';

async function login(page: Page, user: string): Promise<void> {
  await page.goto('/user/login');
  await page.locator('input[name=user_name]').fill(user);
  await page.locator('input[name=password]').fill(PASSWORD);
  await page.locator('form button.primary').first().click();
  await expect(page).not.toHaveURL(/login/);
  await expect(page.locator('#navbar')).toContainText(`Signed in as ${user}`);
}

test('UI-01 old pages open without a server or script error', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`${page.url()}: ${error.message}`));
  page.on('response', (response) => {
    if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`);
  });
  await login(page, 'alice');
  const pages: [string, string][] = [
    ['/issues?q=Login', 'Login fails with ünïcode'],
    ['/explore/repos?q=public-app', 'Public app – ünïcode'],
    ['/alice/public-app', 'Search word: quokka'],
    ['/alice/public-app/commits/branch/main', 'Initial commit'],
    ['/alice/public-app/issues', 'Login fails with ünïcode'],
    ['/alice/public-app/issues/1', 'Edited text'],
    ['/alice/public-app/pulls/5/files', 'src/open.js'],
    ['/alice/public-app/releases', 'Version 1.0'],
    ['/alice/public-app/wiki', 'Welcome'],
    ['/acme/service/actions', 'build'],
    ['/acme/service/settings/branches', 'release/**'],
    ['/org/acme/teams', 'writers'],
  ];
  for (const [path, text] of pages) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    await expect(page.locator('body'), path).toContainText(text);
  }
  expect(problems).toEqual([]);
});

test('UI-02 a comment written in the browser is saved', async ({ page, as, newRepository }) => {
  const repo = await newRepository();
  await as.alice.ok('POST', `/repos/${repo}/issues`, { title: 'Comment here' });
  await login(page, 'alice');
  await page.goto(`/${repo}/issues/1`);
  await page.locator('#comment-form textarea[name=content]').fill('Written in the browser');
  await page.locator('#comment-form button.primary').click();
  await expect(page.locator('.comment-body', { hasText: 'Written in the browser' })).toBeVisible();
  expect((await as.alice.ok('GET', `/repos/${repo}/issues/1/comments`))[0].body).toBe('Written in the browser');
});
