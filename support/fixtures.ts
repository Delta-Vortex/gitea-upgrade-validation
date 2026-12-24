import { test as base, expect } from '@playwright/test';
import { config, type Stage } from '../environment/config.ts';
import { credentials, sshKey, type Credentials, type User } from '../seed/accounts.ts';
import { TEST_PREFIX } from '../seed/queries.ts';
import { Api } from './api.ts';
import { httpUrl, sshEnv } from './git.ts';
import { MailServer, WebhookServer } from './receivers.ts';
import { StubRunner } from './runner.ts';

export { expect };

export interface StageOptions {
  stage: Stage;
}

export interface WorkerFixtures extends StageOptions {
  created: Credentials;
  as: Record<User, Api>;
  mail: MailServer;
  webhooks: WebhookServer;
  runner: StubRunner;
}

export interface TestFixtures {
  /** Creates a private repository with a first commit. Its owner is alice or an organization of hers. */
  newRepository: (options?: { owner?: 'alice' | 'acme'; private?: boolean }) => Promise<string>;
}

let counter = 0;

export const test = base.extend<TestFixtures, WorkerFixtures>({
  stage: ['baseline', { scope: 'worker', option: true }],
  created: [async ({}, use) => use(credentials()), { scope: 'worker' }],
  as: [async ({ created }, use) => {
    await use(Object.fromEntries(Object.entries(created.tokens).map(([user, token]) => [user, Api.withToken(token)])) as Record<User, Api>);
  }, { scope: 'worker' }],
  runner: [async ({ created }, use) => use(new StubRunner(created.runner)), { scope: 'worker' }],
  // Automatic: Gitea sends mail for many actions, and every test should find a working mail server.
  mail: [async ({}, use) => {
    const server = new MailServer();
    await server.start(config.smtpPort);
    await use(server);
    await server.stop();
  }, { scope: 'worker', auto: true }],
  webhooks: [async ({}, use) => {
    const server = new WebhookServer();
    await server.start(config.webhookPort);
    await use(server);
    await server.stop();
  }, { scope: 'worker' }],
  newRepository: async ({ as }, use, info) => {
    await use(async ({ owner = 'alice', private: isPrivate = true } = {}) => {
      const name = `${TEST_PREFIX}${info.project.name}-${process.pid}-${++counter}`;
      await as.alice.ok('POST', owner === 'alice' ? '/user/repos' : `/orgs/${owner}/repos`, { name, private: isPrivate, auto_init: true, default_branch: 'main' });
      return `${owner}/${name}`;
    });
  },
});

export const remote = (created: Credentials, user: User, repo: string) => httpUrl(user, created.tokens[user], repo);
export const ssh = (user: 'bob' | 'wendy' | 'deploy') => sshEnv(sshKey(user));
export const base64 = (text: string) => Buffer.from(text).toString('base64');
