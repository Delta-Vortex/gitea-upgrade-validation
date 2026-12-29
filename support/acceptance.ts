import type { Locator, Page } from '@playwright/test';
import { PASSWORD, type User } from '../seed/accounts.ts';
import { expect, test as base } from './fixtures.ts';

export { expect };

type StorageState = Awaited<ReturnType<ReturnType<Page['context']>['storageState']>>;

/** A private repository with labels and one issue. */
export interface Desk {
  /** alice/<name>. alice owns it, bob may write (maintainer), carol may read (contributor), dave has no access. */
  repo: string;
  /** Opened by carol. */
  issue: number;
}

interface TestFixtures {
  desk: Desk;
  /** Opens a page as this user, or as an anonymous visitor. */
  pageAs: (user: User | undefined, path: string) => Promise<Page>;
}

export const ISSUE = 'Export button does nothing';

export const test = base.extend<TestFixtures, { sessions: Map<User, StorageState> }>({
  sessions: [async ({}, use) => use(new Map()), { scope: 'worker' }],
  desk: async ({ as, newRepository }, use) => {
    const repo = await newRepository();
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/carol`, { permission: 'read' });
    for (const [name, color] of [['bug', '#d73a4a'], ['feature', '#a2eeef']]) {
      await as.alice.ok('POST', `/repos/${repo}/labels`, { name, color });
    }
    const issue = await as.carol.ok('POST', `/repos/${repo}/issues`, { title: ISSUE, body: 'Steps:\n\n1. Open the report\n2. Select Export' });
    await use({ repo, issue: issue.number });
  },
  pageAs: async ({ context, page, sessions }, use) => {
    await use(async (user, path) => {
      await context.clearCookies();
      if (user) {
        const known = sessions.get(user);
        if (known) await context.addCookies(known.cookies);
        else {
          await page.goto('/user/login');
          await page.locator('input[name=user_name]').fill(user);
          await page.locator('input[name=password]').fill(PASSWORD);
          await page.locator('form button.primary').first().click();
          await expect(page).not.toHaveURL(/login/);
          sessions.set(user, await context.storageState());
        }
      }
      await page.goto(path);
      return page;
    });
  },
});

/** The parts of the issue pages that the tests use. */
export const ui = {
  title: (page: Page) => page.locator('#issue_title'),
  /** The editor for the description of a new issue or for a new comment. */
  editor: (page: Page) => page.locator('#new-issue, #comment-form').getByRole('textbox', { name: 'Leave a comment' }),
  create: (page: Page) => page.getByRole('button', { name: 'Create Issue' }),
  comment: (page: Page) => page.getByRole('button', { name: 'Comment', exact: true }),
  /** Close or reopen. */
  status: (page: Page) => page.locator('#status-button'),
  state: (page: Page) => page.locator('.issue-state-label'),
  toast: (page: Page) => page.locator('.toastify'),
  comments: (page: Page) => page.locator('.comment-list .comment-body'),
};

/**
 * Follows a link to a page with an editor. The upload field appears late and moves the buttons below
 * it down. A click at that moment has no effect, so the test continues when the field is there.
 */
export async function openEditor(page: Page, link: string): Promise<void> {
  await page.getByRole('link', { name: link }).click();
  await expect(page.getByRole('button', { name: 'Drop files or click here to upload.' })).toBeVisible();
}

/** A menu in the sidebar of an issue. */
export function sidebar(page: Page, name: 'Labels' | 'Assignees') {
  const field = name === 'Labels' ? 'label_ids' : 'assignee_ids';
  const root = page.locator('.issue-sidebar-combo').filter({ has: page.locator(`input[name=${field}]`) });
  return {
    root,
    opener: root.locator('.ui.dropdown > .fixed-text'),
    search: root.getByPlaceholder(name === 'Labels' ? 'Filter Label' : 'Filter Assignee'),
    menu: root.locator('.ui.dropdown > .menu'),
    item: (text: string) => root.locator('.menu .item').filter({ hasText: text }),
    /** What the page shows as selected while the menu is closed. */
    selected: root.locator(':scope > .ui.list'),
  };
}

/** Selects an entry with the pointer and closes the menu. The page saves and reloads. */
export async function choose(page: Page, name: 'Labels' | 'Assignees', entry: string): Promise<void> {
  const combo = sidebar(page, name);
  await combo.opener.click();
  await combo.item(entry).click();
  const reloaded = page.waitForEvent('load');
  await page.locator('h1').first().click();
  await reloaded;
}

export const focused = (page: Page): Locator => page.locator('*:focus');

/** Presses Tab until this element has the focus. Returns the number of key presses. */
export async function tabTo(page: Page, target: Locator, limit = 90): Promise<number> {
  for (let presses = 1; presses <= limit; presses++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((element) => element === document.activeElement)) return presses;
  }
  throw new Error(`${target} was not reached with ${limit} presses of Tab`);
}
