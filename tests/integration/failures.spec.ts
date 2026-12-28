import { config } from '../../environment/config.ts';
import { restart } from '../../environment/deployment.ts';
import { waitFor } from '../../support/process.ts';
import { expect, issues, pause, test, type Hook } from '../../support/integration.ts';
import type { Answer } from '../../support/webhook-receiver.ts';

/** Gitea's default for DELIVER_TIMEOUT in seconds. compose.yaml does not change it. */
const DELIVER_TIMEOUT = 5;

const FAILURES: { name: string; answer: Answer; status: number; reason?: RegExp }[] = [
  { name: '400', answer: { status: 400 }, status: 400 },
  { name: '401', answer: { status: 401 }, status: 401 },
  { name: '404', answer: { status: 404 }, status: 404 },
  { name: '429 with Retry-After', answer: { status: 429, headers: { 'Retry-After': '1' } }, status: 429 },
  { name: '500', answer: { status: 500 }, status: 500 },
  { name: '503 with Retry-After', answer: { status: 503, headers: { 'Retry-After': '1' } }, status: 503 },
  { name: 'dropped connection', answer: { drop: true }, status: 0, reason: /EOF/ },
  { name: 'timeout', answer: { delayMs: (DELIVER_TIMEOUT + 3) * 1000 }, status: 0, reason: /deadline exceeded|Timeout/ },
];

test.describe('Failing receiver', () => {
  test('FAIL-01 every kind of failure is recorded with its reason and never tried again', { tag: ['@INT-004', '@INT-005'] }, async ({ as, newRepository, newHook, receiver }) => {
    test.setTimeout(180_000);
    const cases: { name: string; hook: Hook; status: number; reason?: RegExp }[] = [];
    for (const { name, answer, status, reason } of FAILURES) {
      const repo = await newRepository();
      const hook = await newHook({ repo });
      receiver.answer(hook.path, answer);
      await issues(as.alice, repo).create();
      cases.push({ name, hook, status, reason });
    }
    for (const { name, hook, status, reason } of cases) {
      const open = await hook.settled();
      expect(open, name).toEqual([expect.objectContaining({ outcome: 'failed', status, recovered: false })]);
      if (reason) expect(open[0].reason, name).toMatch(reason);
    }
    // From here on the receiver would accept everything.
    for (const { hook } of cases) receiver.answer(hook.path);
    await pause(30);
    expect(cases.map(({ name, hook }) => `${name}: ${hook.received.length}`), 'attempts after 30 s').toEqual(cases.map(({ name }) => `${name}: 1`));
    await restart(config.targetVersion);
    await pause(10);
    expect(cases.map(({ name, hook }) => `${name}: ${hook.received.length}`), 'attempts after a restart of Gitea').toEqual(cases.map(({ name }) => `${name}: 1`));
  });

  test('FAIL-02 an unavailable receiver loses the events, and nothing arrives when it returns', { tag: ['@INT-004', '@INT-005'] }, async ({ as, newHook, receiver, repo }) => {
    const hook = await newHook();
    const on = issues(as.alice, repo);
    await receiver.offline();
    const { number } = await on.create();
    await on.close(number);
    const open = await hook.settled();
    expect(open.map((row) => [row.action, row.outcome, row.status])).toEqual([['opened', 'failed', 0], ['closed', 'failed', 0]]);
    expect(open[0].reason).toMatch(/connection refused/);
    await receiver.online();
    await on.comment(number, 'The receiver is back');
    await hook.waitFor(1);
    await pause(10);
    // The new event arrives, the old ones do not.
    expect(hook.log).toEqual(['issue_comment created']);
    expect((await hook.discrepancies()).map((row) => `${row.discrepancy}: ${row.action}, ${row.detail}`)).toEqual([
      'missing: opened, recorded as failed', 'missing: closed, recorded as failed',
    ]);
  });

  test('FAIL-03 a redirect with status 307 or 308 keeps the event', { tag: '@INT-004' }, async ({ as, newRepository, newHook, receiver }) => {
    for (const status of [307, 308]) {
      const repo = await newRepository();
      const hook = await newHook({ repo });
      receiver.answer(hook.path, { status, headers: { Location: `${hook.path}/moved` } });
      await issues(as.alice, repo).create();
      const moved = await waitFor('the redirected delivery', async () => receiver.received(`${hook.path}/moved`)[0], 20);
      expect(moved.method).toBe('POST');
      expect(moved.payload.action).toBe('opened');
    }
  });

  test('FAIL-04 every other status 2xx counts as delivered', { tag: '@INT-004' }, async ({ as, newRepository, newHook, receiver }) => {
    for (const status of [201, 202, 204]) {
      const repo = await newRepository();
      const hook = await newHook({ repo });
      receiver.answer(hook.path, { status });
      await issues(as.alice, repo).create();
      await hook.waitFor(1);
      expect(await hook.settled(), String(status)).toEqual([]);
    }
  });

  test('FAIL-05 with one worker, a hanging receiver delays the webhooks of all repositories', { tag: ['@INT-004', '@INT-006'] }, async ({ as, newRepository, newHook, receiver }) => {
    const HANGING = 3;
    const [broken, healthy] = [await newRepository(), await newRepository()];
    const hanging = await newHook({ repo: broken });
    const other = await newHook({ repo: healthy });
    receiver.answer(hanging.path, { delayMs: (DELIVER_TIMEOUT + 3) * 1000 });
    for (let i = 0; i < HANGING; i++) await issues(as.alice, broken).create();
    const sent = Date.now();
    await issues(as.alice, healthy).create();
    const [delivery] = await other.waitFor(1, 60);
    const seconds = (delivery.arrivedAt - sent) / 1000;
    test.info().annotations.push({ type: 'measured', description: `${seconds.toFixed(1)} s behind ${HANGING} hanging deliveries` });
    console.log(`The healthy webhook waited ${seconds.toFixed(1)} s behind ${HANGING} hanging deliveries`);
    // The first ones are waited for completely. A little tolerance for the start of the first delivery.
    expect(seconds).toBeGreaterThan(HANGING * DELIVER_TIMEOUT - 2);
  });
});
