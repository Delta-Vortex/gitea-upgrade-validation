import { expect, focused, ISSUE, test, ui } from '../../support/acceptance.ts';

const TEXT = 'A long description that must not be lost';

test.describe('Invalid submissions', { tag: '@UAT-003' }, () => {
  test('an empty title is refused, explained and focused', { tag: '@UAT-008' }, async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/new`);
    await ui.editor(page).fill(TEXT);
    await ui.create(page).click();
    await expect(focused(page)).toHaveAttribute('id', 'issue_title');
    // The browser shows this message. Its text depends on the browser.
    expect(await ui.title(page).evaluate((input: HTMLInputElement) => input.validationMessage)).not.toBe('');
    await expect(ui.title(page)).toHaveAttribute('required');
    await expect(ui.editor(page)).toHaveValue(TEXT);
    expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues`)).toHaveLength(1);
  });

  test('a title of spaces is refused with a message in a live region', { tag: '@UAT-008' }, async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/new`);
    await ui.title(page).fill('   ');
    await ui.editor(page).fill(TEXT);
    await ui.create(page).click();
    await expect(ui.toast(page)).toContainText('Title cannot be empty');
    await expect(ui.toast(page)).toHaveAttribute('aria-live', /polite|assertive/);
    await expect(ui.editor(page)).toHaveValue(TEXT);

    // Correcting the title is enough.
    await ui.title(page).fill('Corrected');
    await ui.create(page).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Corrected');
    expect((await as.alice.ok('GET', `/repos/${desk.repo}/issues/2`)).body).toBe(TEXT);
  });

  test('a title can have 255 characters and not more', async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/new`);
    await ui.title(page).pressSequentially('t'.repeat(250));
    await ui.title(page).pressSequentially('123456789');
    await expect(ui.title(page)).toHaveValue(`${'t'.repeat(250)}12345`);
    // The server checks the length too.
    await ui.title(page).evaluate((input: HTMLInputElement) => { input.removeAttribute('maxlength'); input.value = 't'.repeat(256); });
    await ui.create(page).click();
    await expect(ui.toast(page)).toContainText('must contain at most 255 characters');
    expect(await as.alice.ok('GET', `/repos/${desk.repo}/issues`)).toHaveLength(1);
  });

  for (const problem of ['connection', 'session'] as const) {
    test(`the text survives a lost ${problem}`, async ({ context, desk, pageAs }) => {
      const page = await pageAs('carol', `/${desk.repo}/issues/new`);
      await ui.title(page).fill('Still here');
      await ui.editor(page).fill(TEXT);
      const cookies = await context.cookies();
      if (problem === 'connection') await context.setOffline(true);
      else await context.clearCookies();
      await ui.create(page).click();
      await expect(ui.toast(page)).toBeVisible();
      await expect(ui.title(page)).toHaveValue('Still here');
      await expect(ui.editor(page)).toHaveValue(TEXT);

      if (problem === 'connection') await context.setOffline(false);
      else await context.addCookies(cookies);
      await ui.create(page).click();
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Still here');
    });
  }

  test('the comment button is only active when there is text', async ({ desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/${desk.issue}`);
    await expect(ui.comment(page)).toBeDisabled();
    await ui.editor(page).fill('   ');
    await expect(ui.comment(page)).toBeDisabled();
    await ui.editor(page).fill('Text');
    await expect(ui.comment(page)).toBeEnabled();
  });

  test('cancelling the change of a title keeps the old title', async ({ as, desk, pageAs }) => {
    const page = await pageAs('carol', `/${desk.repo}/issues/${desk.issue}`);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('#issue-title-editor input').fill('Something else');
    await page.locator('#issue-title-editor').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(ISSUE);
    expect((await as.alice.ok('GET', `/repos/${desk.repo}/issues/${desk.issue}`)).title).toBe(ISSUE);
  });
});
