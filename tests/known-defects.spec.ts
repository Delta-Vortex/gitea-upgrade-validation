import type { Api } from '../support/api.ts';
import { PASSWORD } from '../seed/accounts.ts';
import { base64, expect, remote, ssh, test } from '../support/fixtures.ts';
import { git, remoteRefs, sshUrl, WorkingCopy } from '../support/git.ts';
import { expectBehaviour, knownDefect } from '../support/known-defect.ts';
import type { StubRunner } from '../support/runner.ts';
import { WebSession } from '../support/web-session.ts';

// Every test creates its own repository. Each one runs before the upgrade, where it must pass, and
// after it. See docs/BUG-REPORTS.md.

test.describe('BUG-001 Wiki address over SSH', () => {
  /** A private repository with a wiki. wendy may write the wiki and has no access to the code. */
  async function handbook(as: Record<'alice' | 'wendy', Api>, newRepository: (o: { owner: 'acme' }) => Promise<string>): Promise<string> {
    const repo = await newRepository({ owner: 'acme' });
    await as.alice.ok('POST', `/repos/${repo}/contents/secret.txt`, { branch: 'main', message: 'Add code', content: base64('private code') });
    await as.alice.ok('POST', `/repos/${repo}/wiki/new`, { title: 'Home', content_base64: base64('Handbook') });
    const teams = (await as.alice.ok('GET', '/orgs/acme/teams')) as { id: number; name: string }[];
    await as.alice.ok('PUT', `/teams/${teams.find((t) => t.name === 'writers')!.id}/repos/${repo}`);
    // The precondition of every test here: direct access to the code is refused.
    expect((await as.wendy.get(`/repos/${repo}/contents/secret.txt`)).status).toBe(403);
    const direct = await git(['ls-remote', sshUrl(repo)], ssh('wendy'));
    expect(direct.stderr).toContain('not authorized to read');
    return repo;
  }

  test('a clone of the wiki contains the wiki', knownDefect('BUG-001', 'the clone contains README.md, secret.txt'), async ({ as, newRepository }) => {
    const repo = await handbook(as, newRepository);
    const copy = await WorkingCopy.clone(sshUrl(`${repo}.wiki`), ssh('bob')).catch(() => undefined);
    // bob is not in the team of this repository, so he must not get anything.
    expect(copy).toBeUndefined();
    const wiki = await WorkingCopy.clone(sshUrl(`${repo}.wiki`), ssh('wendy'));
    const files = (await wiki.git('ls-files')).split('\n').join(', ');
    wiki.remove();
    expectBehaviour(`the clone contains ${files}`, 'the clone contains Home.md');
  });

  test('wiki access does not allow changes to protected code', knownDefect('BUG-001', 'the commit is in the code repository, branch main'), async ({ as, created, newRepository }) => {
    const repo = await handbook(as, newRepository);
    await as.alice.ok('POST', `/repos/${repo}/branch_protections`, { rule_name: 'main', enable_push: false });
    const code = await remoteRefs(remote(created, 'alice', repo));

    const copy = await WorkingCopy.clone(sshUrl(`${repo}.wiki`), ssh('wendy'));
    const commit = await copy.commit('wendy', 'New page', { 'New-page.md': 'Text' });
    await copy.tryPush(sshUrl(`${repo}.wiki`), 'HEAD:main');
    copy.remove();

    const codeNow = await remoteRefs(remote(created, 'alice', repo));
    const wikiNow = await remoteRefs(remote(created, 'alice', `${repo}.wiki`));
    const where = codeNow['refs/heads/main'] === commit ? 'the code repository, branch main' : wikiNow['refs/heads/main'] === commit ? 'the wiki' : 'neither repository';
    if (where === 'the wiki') expect(codeNow).toEqual(code);
    expectBehaviour(`the commit is in ${where}`, 'the commit is in the wiki');
  });
});

test.describe('BUG-002 Repeating a workflow run', () => {
  const TWO_JOBS = `on: push
jobs:
  one:
    runs-on: stub
    steps:
      - run: echo one
  two:
    runs-on: stub
    needs: one
    steps:
      - run: echo two
`;

  async function finishedRun(alice: Api, runner: StubRunner, repo: string): Promise<void> {
    await alice.ok('PATCH', `/repos/${repo}`, { has_actions: true });
    await alice.ok('POST', `/repos/${repo}/contents/.gitea/workflows/jobs.yml`, { branch: 'main', message: 'Add workflow', content: base64(TWO_JOBS) });
    for (const name of ['one', 'two']) {
      const task = await runner.takeJob();
      if (!task) throw new Error(`Job ${name} was not offered to the runner`);
      await runner.finish(task, [name]);
    }
  }

  async function status(session: WebSession, repo: string): Promise<string> {
    const response = await session.postJson(`/${repo}/actions/runs/1/jobs/0`, { logCursors: [] });
    return ((await response.json()) as { state: { run: { status: string } } }).state.run.status;
  }

  for (const { name, path, jobs } of [{ name: 'all jobs', path: '', jobs: 2 }, { name: 'one job', path: '/jobs/1', jobs: 1 }]) {
    test(`${name} run again and finish`, knownDefect('BUG-002', '0 jobs offered to the runner, status waiting, after a cancellation waiting'), async ({ as, runner, newRepository }) => {
      const repo = await newRepository();
      await finishedRun(as.alice, runner, repo);
      const session = await WebSession.login('alice', PASSWORD);
      expect(await status(session, repo)).toBe('success');

      expect((await session.post(`/${repo}/actions/runs/1${path}/rerun`)).status).toBe(200);
      let offered = 0;
      while (offered < jobs) {
        const task = await runner.takeJob(offered === 0 ? 10 : 20);
        if (!task) break;
        offered++;
        await runner.finish(task, ['again']);
      }
      const after = await status(session, repo);
      await session.post(`/${repo}/actions/runs/1/cancel`);
      expectBehaviour(
        `${offered} jobs offered to the runner, status ${after}, after a cancellation ${await status(session, repo)}`,
        `${jobs} jobs offered to the runner, status success, after a cancellation success`);
    });
  }
});

test.describe('BUG-003 Mail', () => {
  test.afterEach(({ mail }) => {
    mail.strict = false;
  });

  test('a strict mail server accepts a notification', knownDefect('BUG-003', 'MAIL FROM:gitea@example.test, refused'), async ({ as, mail, newRepository }) => {
    const repo = await newRepository();
    await as.alice.ok('PUT', `/repos/${repo}/collaborators/bob`, { permission: 'write' });
    const before = mail.mails.length;
    mail.strict = true;
    await as.alice.ok('POST', `/repos/${repo}/issues`, { title: 'Please look at this', assignees: ['bob'] });
    const sent = await mail.waitForMail('assignment', (m) => mail.mails.indexOf(m) >= before);
    expectBehaviour(`${sent.mailCommand.split(' BODY=')[0]}, ${sent.accepted ? 'accepted' : 'refused'}`, 'MAIL FROM:<gitea@example.test>, accepted');
  });
});
