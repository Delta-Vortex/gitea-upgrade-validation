import { createHmac, timingSafeEqual } from 'node:crypto';
import { expect, issues, pause, receiverUrl, test } from '../../support/integration.ts';
import type { Received } from '../../support/webhook-receiver.ts';

test.describe('Subscriptions', () => {
  test('SUB-01 every webhook gets only its events', { tag: ['@INT-008', '@INT-001'] }, async ({ as, newHook, repo }) => {
    const hooks = {
      issues_only: await newHook({ events: ['issues_only'] }),
      issue_comment: await newHook({ events: ['issue_comment'] }),
      issue_label: await newHook({ events: ['issue_label'] }),
      push: await newHook({ events: ['push'] }),
      issues: await newHook({ events: ['issues'] }),
    };
    const on = issues(as.alice, repo);
    const label = await as.alice.ok('POST', `/repos/${repo}/labels`, { name: 'bug', color: '#d73a4a' });
    const { number } = await on.create();
    await as.alice.ok('POST', `/repos/${repo}/issues/${number}/labels`, { labels: [label.id] });
    await on.comment(number, 'Hello');
    await as.alice.ok('POST', `/repos/${repo}/contents/a.txt`, { branch: 'main', message: 'Add a file', content: 'YQ==' });
    await on.close(number);
    await hooks.issues.waitFor(4);
    await hooks.push.waitFor(1);
    await pause(3);
    expect(Object.fromEntries(Object.entries(hooks).map(([name, hook]) => [name, hook.log]))).toEqual({
      issues_only: ['issues opened', 'issues closed'],
      issue_comment: ['issue_comment created'],
      issue_label: ['issue_label label_updated'],
      push: ['push undefined'],
      // In the API, "issues" is the whole group. Only "issues_only" is the single event.
      issues: ['issues opened', 'issue_label label_updated', 'issue_comment created', 'issues closed'],
    });
  });

  test('SUB-02 pull requests and other repositories send nothing to an issue webhook', { tag: '@INT-008' }, async ({ as, newHook, newRepository, repo }) => {
    const hook = await newHook();
    const other = await newRepository();
    await issues(as.alice, other).create();
    await as.alice.ok('POST', `/repos/${repo}/contents/b.txt`, { branch: 'main', new_branch: 'topic', message: 'Add a file', content: 'Yg==' });
    const pull = await as.alice.ok('POST', `/repos/${repo}/pulls`, { head: 'topic', base: 'main', title: 'A pull request' });
    const on = issues(as.alice, repo);
    await on.comment(pull.number, 'A comment on the pull request');
    await on.create({ title: 'The only issue' });
    await hook.waitFor(1);
    await pause(3);
    expect(hook.received.map((d) => d.payload.issue.title)).toEqual(['The only issue']);
  });

  test('SUB-03 a webhook of the organization gets the issues of its repositories', { tag: '@INT-008' }, async ({ as, newRepository, receiver }) => {
    const path = `/organization-${process.pid}`;
    const { id } = await as.alice.ok('POST', '/orgs/acme/hooks', { type: 'gitea', active: true, events: ['issues'], config: { url: receiverUrl(path), content_type: 'json' } });
    try {
      const inside = await newRepository({ owner: 'acme' });
      const outside = await newRepository();
      await issues(as.alice, outside).create();
      await issues(as.alice, inside).create();
      await expect.poll(() => receiver.received(path).length, { timeout: 20_000 }).toBe(1);
      const [delivery] = receiver.received(path);
      expect(delivery.payload.repository.full_name).toBe(inside);
      expect(delivery.headers['x-gitea-hook-installation-target-type']).toBe('organization');
    } finally {
      await as.alice.ok('DELETE', `/orgs/acme/hooks/${id}`);
    }
  });
});

test.describe('Signature and authorization', () => {
  const SECRET = 'synthetic-secret-æøå';
  const hmac = (algorithm: string, secret: string, content: string | Buffer) => createHmac(algorithm, secret).update(content).digest('hex');

  /** What a receiver should do: compare the signature of the exact bytes. */
  const isValid = (signature: unknown, secret: string, content: string | Buffer) => {
    const expected = Buffer.from(hmac('sha256', secret, content));
    const actual = Buffer.from(String(signature));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  };
  const signature = (delivery: Received) => delivery.headers['x-gitea-signature'];

  test('SIG-01 the signature fits the exact content and nothing else', { tag: '@INT-008' }, async ({ as, newHook, repo }) => {
    const hook = await newHook({ secret: SECRET });
    await issues(as.alice, repo).create({ body: 'Æøå 🚀 <b>&amp;</b>' });
    const [delivery] = await hook.waitFor(1);
    expect(isValid(signature(delivery), SECRET, delivery.raw)).toBe(true);
    expect(delivery.headers['x-hub-signature-256']).toBe(`sha256=${hmac('sha256', SECRET, delivery.raw)}`);
    expect(delivery.headers['x-hub-signature']).toBe(`sha1=${hmac('sha1', SECRET, delivery.raw)}`);
    // The receiver must refuse these three.
    expect(isValid(signature(delivery), 'another secret', delivery.raw)).toBe(false);
    expect(isValid(signature(delivery), SECRET, delivery.text.replace('"opened"', '"closed"'))).toBe(false);
    expect(isValid(signature(delivery), SECRET, JSON.stringify(delivery.payload)), 'JSON that was read and written again').toBe(false);
    expect(delivery.text).not.toContain(SECRET);
  });

  test('SIG-02 with a form body, the signature belongs to the payload field', { tag: '@INT-008' }, async ({ as, newHook, repo }) => {
    const hook = await newHook({ secret: SECRET, contentType: 'form' });
    await issues(as.alice, repo).create();
    const [delivery] = await hook.waitFor(1);
    expect(isValid(signature(delivery), SECRET, delivery.text)).toBe(true);
    expect(isValid(signature(delivery), SECRET, delivery.raw)).toBe(false);
  });

  test('SIG-03 without a secret, the signature headers exist but are empty', { tag: '@INT-008' }, async ({ as, newHook, repo }) => {
    const hook = await newHook();
    await issues(as.alice, repo).create();
    const [{ headers }] = await hook.waitFor(1);
    expect([headers['x-gitea-signature'], headers['x-hub-signature-256'], headers['x-hub-signature']]).toEqual(['', 'sha256=', 'sha1=']);
    expect(headers.authorization).toBeUndefined();
  });

  test('SIG-04 the authorization header is sent and hidden in the delivery history', { tag: '@INT-008' }, async ({ as, newHook, pageAs, repo }) => {
    const hook = await newHook({ authorization: 'Bearer synthetic-token' });
    await issues(as.alice, repo).create();
    const [delivery] = await hook.waitFor(1);
    expect(delivery.headers.authorization).toBe('Bearer synthetic-token');
    await hook.settled();
    const page = await pageAs('alice', hook.page);
    await page.getByRole('button', { name: delivery.uuid }).click();
    const request = page.locator('.webhook-info').first();
    await expect(request).toContainText('Authorization: ******');
    await expect(request).not.toContainText('synthetic-token');
  });

  test('SIG-05 only administrators of the repository see the webhook', { tag: '@INT-008' }, async ({ as, newHook, repo }) => {
    const hook = await newHook({ secret: SECRET });
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
    expect((await as.bob.send('GET', `/repos/${repo}/hooks/${hook.id}`)).status).toBe(403);
    const own = await as.alice.ok('GET', `/repos/${repo}/hooks/${hook.id}`);
    expect(JSON.stringify(own)).not.toContain(SECRET);
  });
});
