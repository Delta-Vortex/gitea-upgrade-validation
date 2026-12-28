import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, sidebar, test, ui } from '../../support/acceptance.ts';

/**
 * Violations that already exist in 1.25.5: rule and number of elements. They are assessed in
 * docs/acceptance/ACCESSIBILITY.md. A new rule or more elements is a regression and fails.
 * Fewer are only noted: then this list should be reduced.
 */
const ACCEPTED: Record<string, Record<string, number>> = {
  list: { 'aria-required-children': 3, 'color-contrast': 6, 'label-content-name-mismatch': 1, 'target-size': 3 },
  'new issue': { 'aria-allowed-attr': 1, 'aria-required-children': 3, 'button-name': 1, 'color-contrast': 4, 'label-content-name-mismatch': 1, 'target-size': 3 },
  'error message': { 'aria-allowed-attr': 1, 'aria-required-children': 3, 'button-name': 2, 'color-contrast': 3, 'label-content-name-mismatch': 1, 'target-size': 3 },
  'open issue': { 'aria-allowed-attr': 1, 'aria-required-children': 3, 'button-name': 4, 'color-contrast': 6, label: 1, 'label-content-name-mismatch': 1, 'link-name': 2, 'target-size': 3 },
  'label menu': { 'aria-allowed-attr': 1, 'aria-required-children': 4, 'button-name': 4, 'color-contrast': 7, label: 1, 'label-content-name-mismatch': 1, 'link-name': 2, 'target-size': 4 },
  'closed issue': { 'aria-allowed-attr': 1, 'aria-required-children': 3, 'button-name': 4, 'color-contrast': 5, label: 1, 'label-content-name-mismatch': 1, 'link-name': 3, 'target-size': 3 },
  'small list': { 'aria-prohibited-attr': 1, 'aria-required-children': 3, 'color-contrast': 6, 'label-content-name-mismatch': 1, 'link-name': 1, 'target-size': 3 },
  'small issue': { 'aria-allowed-attr': 1, 'aria-prohibited-attr': 1, 'aria-required-children': 3, 'button-name': 4, 'color-contrast': 6, label: 1, 'label-content-name-mismatch': 1, 'link-name': 2, 'target-size': 3 },
};

/** Returns what is worse than ACCEPTED. The complete result is attached to the report. */
async function scan(page: Page, name: string): Promise<string[]> {
  // The number of notifications depends on the tests that ran before.
  const { violations } = await new AxeBuilder({ page }).exclude('.notification_count').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  await test.info().attach(`axe ${name}`, { body: JSON.stringify(violations, null, 2), contentType: 'application/json' });
  const accepted = ACCEPTED[name] ?? {};
  for (const [rule, count] of Object.entries(accepted)) {
    const now = violations.find((v) => v.id === rule)?.nodes.length ?? 0;
    if (now < count) test.info().annotations.push({ type: 'fewer violations', description: `${name}: ${rule} ${now} instead of ${count}` });
  }
  return violations
    .filter((v) => v.nodes.length > (accepted[v.id] ?? 0))
    .map((v) => `${v.id}: ${v.nodes.length} instead of ${accepted[v.id] ?? 0} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`);
}

test.describe('axe', { tag: ['@UAT-007', '@UAT-010'] }, () => {
  test('no new violations on the pages of the workflow', async ({ desk, pageAs }) => {
    const page = await pageAs('bob', `/${desk.repo}/issues`);
    expect.soft(await scan(page, 'list'), 'list').toEqual([]);
    await page.goto(`/${desk.repo}/issues/new`);
    expect.soft(await scan(page, 'new issue'), 'new issue').toEqual([]);
    await ui.title(page).fill('   ');
    await ui.create(page).click();
    await expect(ui.toast(page)).toBeVisible();
    await page.waitForTimeout(500); // the message fades in, which changes the measured contrast
    expect.soft(await scan(page, 'error message'), 'error message').toEqual([]);
    await page.goto(`/${desk.repo}/issues/${desk.issue}`);
    expect.soft(await scan(page, 'open issue'), 'open issue').toEqual([]);
    await sidebar(page, 'Labels').opener.click();
    await expect(sidebar(page, 'Labels').menu).toBeVisible();
    await page.waitForTimeout(500);
    expect.soft(await scan(page, 'label menu'), 'label menu').toEqual([]);
    await page.keyboard.press('Escape');
    await ui.status(page).click();
    await expect(ui.state(page)).toHaveText('Closed');
    expect.soft(await scan(page, 'closed issue'), 'closed issue').toEqual([]);
  });

  test('no new violations on a small screen', { tag: '@UAT-009' }, async ({ desk, pageAs }) => {
    const page = await pageAs('bob', `/${desk.repo}/issues`);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.reload();
    expect.soft(await scan(page, 'small list'), 'small list').toEqual([]);
    await page.goto(`/${desk.repo}/issues/${desk.issue}`);
    expect.soft(await scan(page, 'small issue'), 'small issue').toEqual([]);
  });

  test('the scan finds a problem that is added on purpose', async ({ desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/new`);
    await ui.title(page).evaluate((input) => { input.removeAttribute('placeholder'); input.after(document.createElement('button')); });
    expect((await scan(page, 'new issue')).join()).toMatch(/label: 1 instead of 0/);
  });
});
