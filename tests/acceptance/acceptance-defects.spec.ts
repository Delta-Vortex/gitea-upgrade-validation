import { AxeBuilder } from '@axe-core/playwright';
import type { Locator } from '@playwright/test';
import { expect, focused, sidebar, tabTo, test, ui } from '../../support/acceptance.ts';
import { expectBehaviour, knownDefect } from '../../support/known-defect.ts';

// Confirmed defects of Gitea 1.25.5 (docs/acceptance/BUG-REPORTS.md). These tests fail until the
// defects are fixed. The precondition of a test is checked before the behaviour is compared.

for (const [menu, entry] of [['Labels', 'bug'], ['Assignees', 'alice']] as const) {
  test(`${menu}: a selection is saved when the menu is left with Tab`, {
    ...knownDefect('BUG-004', 'the menu stays open, nothing is saved'), tag: ['@UAT-002', '@UAT-006'],
  }, async ({ as, desk, pageAs }) => {
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    const combo = sidebar(page, menu);
    await tabTo(page, combo.search);
    await page.keyboard.type(entry);
    await expect(combo.item(entry)).toHaveClass(/selected/);
    await page.keyboard.press('Enter');
    await expect(combo.item(entry)).toHaveClass(/checked/);
    await tabTo(page, page.getByRole('button', { name: 'Subscribe' }), 20);
    await page.waitForTimeout(1500); // the request, if there is one
    const open = await combo.menu.isVisible();
    const { labels, assignees } = await as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}`);
    const saved = labels.length + (assignees?.length ?? 0) > 0;
    expectBehaviour(`the menu ${open ? 'stays open' : 'closes'}, ${saved ? 'the selection' : 'nothing'} is saved`, 'the menu closes, the selection is saved');
  });

  test(`${menu}: the focused field exposes the state of the menu`, {
    ...knownDefect('BUG-005', 'expanded: null, active option: null, selected options: 0'), tag: ['@UAT-007', '@UAT-008'],
  }, async ({ desk, pageAs }) => {
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    const combo = sidebar(page, menu);
    await tabTo(page, combo.search);
    await page.keyboard.type(entry);
    await expect(combo.item(entry)).toHaveClass(/selected/);
    await page.keyboard.press('Enter');
    await expect(combo.item(entry)).toHaveClass(/checked/);
    const expanded = await combo.search.getAttribute('aria-expanded');
    const active = await combo.search.getAttribute('aria-activedescendant');
    const chosen = await combo.menu.locator('[aria-selected=true], [aria-checked=true]').count();
    expectBehaviour(`expanded: ${expanded}, active option: ${active && 'set'}, selected options: ${chosen}`, 'expanded: true, active option: set, selected options: 1');
  });
}

// Between 321 and about 400 pixels it depends on the font whether the menu fits, see the bug report.
test('the assignee filter fits on a screen of 320 pixels', {
  ...knownDefect('BUG-006', 'cut off at the left'), tag: ['@UAT-005', '@UAT-009'],
}, async ({ desk, pageAs }) => {
  const page = await pageAs('bob', `/${desk.repo}/issues`);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.reload();
  const filter = page.locator('.issue-list-toolbar-right .ui.dropdown').filter({ hasText: /^\s*Assignee/ }).first();
  await filter.click();
  const menu = filter.locator(':scope > .menu');
  await expect(menu).toBeVisible();
  const { x, width } = (await menu.boundingBox())!;
  expectBehaviour(x < 0 ? 'cut off at the left' : x + width > 320 ? 'cut off at the right' : 'completely visible', 'completely visible');
});

test('the preview can be opened with the keyboard', {
  ...knownDefect('BUG-007', 'Preview is not reached with Tab'), tag: '@UAT-006',
}, async ({ desk, pageAs }) => {
  const page = await pageAs('carol', `/${desk.repo}/issues/${desk.issue}`);
  const preview = page.locator('#comment-form [data-tab-for=markdown-previewer]');
  await expect(preview).toBeVisible();
  const reached = await tabTo(page, preview, 100).then(() => true, () => false);
  expectBehaviour(`Preview is ${reached ? '' : 'not '}reached with Tab`, 'Preview is reached with Tab');
});

test('all controls of an issue have an accessible name', {
  ...knownDefect('BUG-008', 'without a name: reactions, comment menu, monospace font, title, due date button, dependency, dependency button'), tag: '@UAT-007',
}, async ({ desk, pageAs }) => {
  const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
  const actions = page.locator('.comment-header').first().locator('.action.dropdown');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const controls: Record<string, Locator> = {
    'comment editor': ui.editor(page), // has a name, so the check itself works
    reactions: actions.nth(0),
    'comment menu': actions.nth(1),
    'monospace font': page.locator('.markdown-switch-monospace').first(),
    title: page.locator('#issue-title-editor input'),
    'due date button': page.locator('.issue-due-form button'),
    dependency: page.locator('#addDependencyForm input[role=combobox], #addDependencyForm input.search').first(),
    'dependency button': page.locator('#addDependencyForm button'),
  };
  const unnamed: string[] = [];
  for (const [name, control] of Object.entries(controls)) {
    await expect(control, name).toBeVisible();
    await expect(control).toHaveAccessibleName(/\S/, { timeout: 500 }).catch(() => unnamed.push(name));
  }
  expectBehaviour(`without a name: ${unnamed.join(', ') || 'none'}`, 'without a name: none');
});

test('the upload area shows the focus', {
  ...knownDefect('BUG-009', 'looks the same with the focus'), tag: '@UAT-007',
}, async ({ desk, pageAs }) => {
  const page = await pageAs('carol', `/${desk.repo}/issues/new`);
  const area = page.locator('.dropzone');
  const before = await area.screenshot();
  await tabTo(page, page.locator('.dz-button'));
  await page.waitForTimeout(500);
  const same = before.equals(await area.screenshot());
  expectBehaviour(`looks ${same ? 'the same' : 'different'} with the focus`, 'looks different with the focus');
});

test('an empty new title is refused with a message', {
  ...knownDefect('BUG-010', 'no message, the editor is closed'), tag: ['@UAT-003', '@UAT-008'],
}, async ({ desk, pageAs }) => {
  const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const field = page.locator('#issue-title-editor input');
  await field.fill('');
  await page.locator('#issue-title-editor').getByRole('button', { name: 'Save' }).click();
  await page.waitForTimeout(1500);
  const message = (await ui.toast(page).count()) > 0 || (await page.locator('.flash-error').count()) > 0 || (await field.evaluate((input: HTMLInputElement) => !input.validity.valid));
  expectBehaviour(`${message ? 'a' : 'no'} message, the editor is ${(await field.isVisible()) ? 'open' : 'closed'}`, 'a message, the editor is open');
});

test('closing an issue is announced or keeps the focus', {
  ...knownDefect('BUG-011', 'focus: body, live region: none'), tag: '@UAT-008',
}, async ({ desk, pageAs }) => {
  const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
  await tabTo(page, ui.status(page));
  await page.keyboard.press('Enter');
  await expect(ui.state(page)).toHaveText('Closed');
  await page.waitForTimeout(500);
  const focus = (await focused(page).count()) === 0 ? 'body' : 'kept';
  const live = await page.locator('[aria-live], [role=status], [role=alert]').filter({ hasText: /closed/i }).count();
  expectBehaviour(focus === 'kept' || live > 0 ? 'announced' : `focus: ${focus}, live region: none`, 'announced');
});

test('a comment of spaces is refused', {
  ...knownDefect('BUG-012', 'the comment is stored'), tag: '@UAT-003',
}, async ({ as, desk, pageAs }) => {
  const page = await pageAs('carol', `/${desk.repo}/issues/${desk.issue}`);
  await ui.editor(page).fill('   ');
  await expect(ui.comment(page)).toBeDisabled();
  await ui.editor(page).press('Control+Enter');
  await page.waitForTimeout(1500);
  const comments = await as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}/comments`);
  expectBehaviour(`the comment is ${comments.length ? 'stored' : 'refused'}`, 'the comment is refused');
});

for (const [problem, technical] of [['connection', 'Failed to fetch'], ['session', 'Invalid CSRF token']] as const) {
  test(`a lost ${problem} is explained in plain language`, {
    ...knownDefect('BUG-013', `the message is technical: ${technical}`), tag: '@UAT-003',
  }, async ({ context, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/new`);
    await ui.title(page).fill('Title');
    if (problem === 'connection') await context.setOffline(true);
    else await context.clearCookies();
    await ui.create(page).click();
    await expect(ui.toast(page)).toBeVisible();
    const text = await ui.toast(page).innerText();
    expectBehaviour(text.includes(technical) ? `the message is technical: ${technical}` : 'the message is understandable', 'the message is understandable');
  });
}

test('text has a contrast of at least 4.5 to 1', {
  ...knownDefect('BUG-014', 'New Issue 3.98, Open 2.56, carol 3.98, Powered by Gitea 3.72, Licenses 3.72, API 3.72'), tag: '@UAT-007',
}, async ({ desk, pageAs }) => {
  const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
  // The number of notifications depends on the tests that ran before.
  const { violations } = await new AxeBuilder({ page }).exclude('.notification_count').withRules(['color-contrast']).analyze();
  const found: string[] = [];
  for (const node of violations.flatMap((v) => v.nodes)) {
    const text = (await page.locator(node.target.join(' ')).first().innerText()).trim();
    found.push(`${text} ${(node.any[0].data as { contrastRatio: number }).contrastRatio}`);
  }
  expectBehaviour(found.join(', ') || 'sufficient', 'sufficient');
});
