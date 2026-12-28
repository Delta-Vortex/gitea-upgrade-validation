import type { Locator } from '@playwright/test';
import { expect, focused, sidebar, tabTo, test, ui } from '../../support/acceptance.ts';

// Only key presses, from the opened page to the result. No click(), fill() or focus().
test.describe('Keyboard', { tag: '@UAT-006' }, () => {
  test('a contributor creates an issue and comments on it', { tag: '@UAT-001' }, async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues`);
    await tabTo(page, page.getByRole('link', { name: 'New Issue' }));
    await page.keyboard.press('Enter');
    await expect(focused(page)).toHaveAttribute('id', 'issue_title');
    await page.keyboard.type('Only with keys');
    await tabTo(page, ui.editor(page));
    await page.keyboard.type('Description');
    await tabTo(page, ui.create(page));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Only with keys');

    await tabTo(page, ui.editor(page));
    await page.keyboard.type('Comment');
    await tabTo(page, ui.comment(page));
    await page.keyboard.press('Space');
    await expect(ui.comments(page).last()).toContainText('Comment');
    expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues/2`)).toMatchObject({ title: 'Only with keys', body: 'Description', comments: 1 });
  });

  test('a maintainer labels, assigns, closes and reopens an issue', { tag: '@UAT-002' }, async ({ as, desk, pageAs }) => {
    const stored = () => as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}`);
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    for (const [menu, entry] of [['Labels', 'feature'], ['Assignees', 'alice']] as const) {
      const combo = sidebar(page, menu);
      await tabTo(page, combo.search);
      await expect(combo.menu).toBeVisible();
      await page.keyboard.type(entry);
      await expect(combo.item(entry)).toHaveClass(/selected/);
      await page.keyboard.press('Enter');
      await expect(combo.item(entry)).toHaveClass(/checked/);
      // Escape saves. Tab does not, see BUG-004.
      const reloaded = page.waitForEvent('load');
      await page.keyboard.press('Escape');
      await reloaded;
      await expect(combo.selected).toContainText(entry);
    }
    expect(await stored()).toMatchObject({ labels: [{ name: 'feature' }], assignees: [{ login: 'alice' }] });
    for (const [state, text] of [['closed', 'Closed'], ['open', 'Open']]) {
      await tabTo(page, ui.status(page));
      await page.keyboard.press('Enter');
      await expect(ui.state(page)).toHaveText(text);
      expect((await stored()).state).toBe(state);
    }
  });

  test('the title can be changed, and Escape or Tab never trap the focus', async ({ desk, pageAs }) => {
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    await tabTo(page, page.getByRole('button', { name: 'Edit', exact: true }));
    await page.keyboard.press('Enter');
    await expect(focused(page)).toHaveAttribute('name', 'title');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('New title');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('New title');
    // WCAG 2.1.2: Tab gets from the first element to the last link of the page.
    await tabTo(page, page.getByRole('link', { name: 'API', exact: true }), 120);
  });

  test('the order of the new issue form follows its layout', { tag: '@UAT-007' }, async ({ desk, pageAs }) => {
    const page = await pageAs('bob', `/${desk.repo}/issues/new`);
    await expect(ui.title(page)).toBeFocused();
    const steps = [ui.editor(page), ui.create(page), sidebar(page, 'Labels').search, sidebar(page, 'Assignees').search];
    for (const step of steps) await tabTo(page, step, 20);
  });

  test('the focus is visible on the controls of the workflow', { tag: '@UAT-007' }, async ({ desk, pageAs }) => {
    const look = (target: Locator) => target.evaluate((element) => {
      const style = getComputedStyle(element);
      const outline = style.outlineStyle === 'none' ? 'none' : `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
      return [outline, style.boxShadow, style.borderColor, style.backgroundColor].join(' | ');
    });
    const page = await pageAs('bob', `/${desk.repo}/issues/${desk.issue}`);
    const check = async (targets: Record<string, Locator>) => {
      await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
      for (const [name, target] of Object.entries(targets)) {
        const before = await look(target);
        await tabTo(page, target);
        expect(await look(target), name).not.toBe(before);
      }
    };
    await check({
      'New Issue': page.getByRole('button', { name: 'New Issue' }),
      'comment editor': ui.editor(page),
      'Close Issue': ui.status(page),
      'label filter': sidebar(page, 'Labels').search,
    });
    await page.goto(`/${desk.repo}/issues/new`);
    await check({ editor: ui.editor(page), 'Create Issue': ui.create(page) });
    await page.goto(`/${desk.repo}/issues`);
    await check({ 'New Issue link': page.getByRole('link', { name: 'New Issue' }), issue: page.locator('a.issue-title').first() });
  });
});
