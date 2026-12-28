import { createHmac } from 'node:crypto';
import { config } from '../../environment/config.ts';
import { start, stop } from '../../environment/deployment.ts';
import { expectBehaviour, knownDefect } from '../../support/known-defect.ts';
import { waitFor } from '../../support/process.ts';
import { expect, issues, pause, test } from '../../support/integration.ts';

// Confirmed defects of Gitea 1.25.5 (docs/integration/BUG-REPORTS.md). These tests fail until the
// defects are fixed. The precondition of a test is checked before the behaviour is compared.

test('an edit through the API keeps the settings that it does not mention', {
  ...knownDefect('BUG-016', 'events: push, authorization header: missing, "closed" received: no'), tag: ['@INT-008', '@INT-001'],
}, async ({ as, newHook, repo }) => {
  const hook = await newHook({ events: ['issues'], authorization: 'Bearer synthetic-token' });
  const on = issues(as.alice, repo);
  const { number } = await on.create();
  const [first] = await hook.waitFor(1);
  expect(first.headers.authorization).toBe('Bearer synthetic-token');
  await as.alice.ok('PATCH', `/repos/${repo}/hooks/${hook.id}`, { active: true }); // changes nothing
  const after = await as.alice.ok('GET', `/repos/${repo}/hooks/${hook.id}`);
  await on.close(number);
  const received = await hook.waitFor(2, 10).then(() => true, () => false);
  const events = after.events.includes('issues') ? 'issues' : after.events.join(', ');
  expectBehaviour(`events: ${events}, authorization header: ${after.authorization_header ? 'present' : 'missing'}, "closed" received: ${received ? 'yes' : 'no'}`,
    'events: issues, authorization header: present, "closed" received: yes');
});

for (const status of [301, 302, 303]) {
  test(`a redirect with status ${status} is not a successful delivery of a lost event`, {
    ...knownDefect('BUG-017', 'the event is lost and recorded as delivered'), tag: ['@INT-004', '@INT-005'],
  }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const target = `${hook.path}/moved`;
    receiver.answer(hook.path, { status, headers: { Location: target } });
    await issues(as.alice, repo).create();
    await hook.waitFor(1);
    const open = await waitFor('the result', async () => {
      const rows = await hook.status();
      return rows.every((row) => row.outcome === 'failed') && rows;
    });
    const arrived = receiver.received(target).some((d) => d.payload?.action === 'opened');
    expectBehaviour(`the event is ${arrived ? 'forwarded' : 'lost'} and recorded as ${open.length ? 'failed' : 'delivered'}`,
      arrived ? 'the event is forwarded and recorded as delivered' : 'the event is lost and recorded as failed');
  });
}

test('every failed delivery can be found in the web interface', {
  ...knownDefect('BUG-018', '10 of 12 failed deliveries are shown, page 2 shows the same ones, API: 404'), tag: '@INT-005',
}, async ({ as, newHook, pageAs, receiver, repo }) => {
  const hook = await newHook();
  receiver.answer(hook.path, { status: 503 });
  const { number } = await issues(as.alice, repo).create();
  for (let i = 1; i < 12; i++) await issues(as.alice, repo).comment(number, `Comment ${i}`);
  const failed = (await waitFor('twelve failures', async () => {
    const rows = await hook.status();
    return rows.length === 12 && rows.every((row) => row.outcome === 'failed') && rows;
  })).map((row) => row.uuid);
  const shown = async (path: string) => {
    const page = await pageAs('alice', path);
    const uuids = await page.locator('button.show-panel').allTextContents();
    expect(uuids.length, 'entries in the history').toBeGreaterThan(0);
    return uuids.map((text) => text.trim());
  };
  const first = await shown(hook.page);
  const second = await shown(`${hook.page}?page=2`);
  const found = new Set([...first, ...second]);
  const more = second.join() === first.join() ? 'page 2 shows the same ones' : 'page 2 shows others';
  const api = (await as.alice.send('GET', `/repos/${repo}/hooks/${hook.id}/deliveries`)).status;
  expectBehaviour(failed.every((uuid) => found.has(uuid)) ? 'all are shown' : `${failed.filter((uuid) => found.has(uuid)).length} of 12 failed deliveries are shown, ${more}, API: ${api}`, 'all are shown');
});

test('a new secret sent through the API is used', {
  ...knownDefect('BUG-019', 'answer 200, signed with the old secret'), tag: '@INT-008',
}, async ({ as, newHook, repo }) => {
  const hook = await newHook({ secret: 'old-secret' });
  const { status } = await as.alice.send('PATCH', `/repos/${repo}/hooks/${hook.id}`, { events: ['issues'], config: { secret: 'new-secret' } });
  await issues(as.alice, repo).create();
  const [delivery] = await hook.waitFor(1);
  const signedWith = ['old', 'new'].find((name) => createHmac('sha256', `${name}-secret`).update(delivery.raw).digest('hex') === delivery.headers['x-gitea-signature']);
  expectBehaviour(status === 200 ? `answer 200, signed with the ${signedWith} secret` : 'refused', status === 200 ? 'answer 200, signed with the new secret' : 'refused');
});

test('a new issue with an assignee sends valid events in a usable order', {
  ...knownDefect('BUG-020', 'assigned (created 1970), opened (created today)'), tag: ['@INT-002', '@INT-006'],
}, async ({ as, newHook, repo }) => {
  const hook = await newHook();
  await issues(as.alice, repo).create({ assignees: ['alice'] });
  await hook.waitFor(2);
  const today = Date.now() - 86_400_000;
  const observed = hook.received.map(({ payload: { action, issue } }) => `${action} (created ${Date.parse(issue.created_at) > today ? 'today' : issue.created_at.slice(0, 4)})`);
  expectBehaviour(observed.join(', '), 'opened (created today), assigned (created today)');
});

test('a normal restart does not lose the result of a running delivery', {
  ...knownDefect('BUG-021', '1 attempt, recorded as interrupted'), tag: ['@INT-004', '@INT-005'],
}, async ({ as, newHook, receiver, repo }) => {
  const hook = await newHook();
  receiver.answer(hook.path, { delayMs: 2000 }); // far below the time limit of five seconds
  await issues(as.alice, repo).create();
  await hook.waitFor(1);
  await stop(config.targetVersion); // Docker allows 60 seconds
  receiver.answer(hook.path);
  await start(config.targetVersion);
  await pause(10);
  const [row] = await hook.status();
  const attempts = hook.received.length;
  // Finishing the delivery and repeating it are both correct.
  expectBehaviour(row ? `${attempts} attempt${attempts === 1 ? '' : 's'}, recorded as ${row.outcome}` : 'recorded as delivered', 'recorded as delivered');
});

test('the test button sends an event or says that it cannot', {
  ...knownDefect('BUG-022', 'message: An event has been added to the delivery queue, recorded events: 0'), tag: '@INT-008',
}, async ({ newHook, pageAs }) => {
  const hook = await newHook({ events: ['issues'] });
  const page = await pageAs('alice', hook.page);
  await page.getByRole('button', { name: 'Test Push Event' }).click();
  const message = page.locator('.flash-message').first();
  await expect(message).toBeVisible({ timeout: 15_000 }); // the page loads again after five seconds
  await pause(3);
  const sent = hook.received.length;
  const text = (await message.innerText()).split('.')[0].trim();
  expectBehaviour(sent ? 'an event is sent' : `message: ${text}, recorded events: ${sent}`, 'an event is sent');
});
