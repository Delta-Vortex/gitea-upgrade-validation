import { config } from '../environment/config.ts';
import { PASSWORD } from '../seed/accounts.ts';
import { expect, test as base } from './acceptance.ts';
import type { Api } from './api.ts';
import { waitFor } from './process.ts';
import { reconcile } from './reconciliation.ts';
import { WebSession } from './web-session.ts';
import { WebhookReceiver, type Received } from './webhook-receiver.ts';

export { expect };

export interface IntegrationOptions {
  /** Effective number of webhook workers of the installation, set by scripts/integrate.ts. */
  webhookWorkers: number;
}

interface HookOptions {
  events?: string[];
  secret?: string;
  authorization?: string;
  contentType?: 'json' | 'form';
}

/** A webhook of a repository and what the receiver got from it. */
export class Hook {
  readonly id: number;
  readonly path: string;
  readonly repo: string;
  private readonly receiver: WebhookReceiver;

  constructor(id: number, path: string, repo: string, receiver: WebhookReceiver) {
    this.id = id;
    this.path = path;
    this.repo = repo;
    this.receiver = receiver;
  }

  get received(): Received[] {
    return this.receiver.received(this.path);
  }

  /** Actions of the received events in the order of arrival, e.g. `issues opened`. */
  get log(): string[] {
    return this.received.map((d) => `${d.eventType} ${d.payload?.action}`);
  }

  get page(): string {
    return `/${this.repo}/settings/hooks/${this.id}`;
  }

  async waitFor(count: number, seconds = 30): Promise<Received[]> {
    return waitFor(`${count} deliveries to ${this.path}`, async () => this.received.length >= count && this.received, seconds, 50);
  }

  /** Waits until Gitea has recorded a result for every event of this webhook. */
  async settled(seconds = 60): Promise<any[]> {
    return waitFor('all deliveries have a result', async () => {
      const open = await reconcile('04-delivery-status', this.id);
      return open.every((row) => row.outcome === 'failed') && open;
    }, seconds);
  }

  /** What is not delivered, with the reason. */
  status = () => reconcile('04-delivery-status', this.id);

  /** Differences between the records of Gitea and the journal of the receiver. */
  discrepancies = () => reconcile('07-received-vs-records', this.id, this.received);
}

interface TestFixtures {
  /** A private repository of alice. Creates webhooks on it. */
  repo: string;
  newHook: (options?: HookOptions & { repo?: string }) => Promise<Hook>;
  /** Presses the replay button of the delivery history, without a browser. */
  replay: (hook: Hook, uuid: string) => Promise<void>;
}

let counter = 0;

export const test = base.extend<TestFixtures, IntegrationOptions & { receiver: WebhookReceiver }>({
  webhookWorkers: [1, { scope: 'worker', option: true }],
  receiver: [async ({}, use) => {
    const receiver = new WebhookReceiver(config.webhookPort);
    await receiver.online();
    await use(receiver);
    await receiver.offline();
  }, { scope: 'worker' }],
  // Some tests restart Gitea, which ends all sessions. So every page begins with a new sign-in.
  pageAs: async ({ pageAs, sessions }, use) => {
    await use((user, path) => {
      sessions.clear();
      return pageAs(user, path);
    });
  },
  repo: async ({ newRepository }, use) => use(await newRepository()),
  newHook: async ({ as, repo, receiver }, use) => {
    const hooks: Hook[] = [];
    await use(async ({ events = ['issues'], secret, authorization, contentType = 'json', repo: other = repo } = {}) => {
      const path = `/hook-${process.pid}-${++counter}`;
      const { id } = await as.alice.ok('POST', `/repos/${other}/hooks`, {
        type: 'gitea', active: true, events, ...(authorization ? { authorization_header: authorization } : {}),
        config: { url: receiverUrl(path), content_type: contentType, ...(secret ? { secret } : {}) },
      });
      const hook = new Hook(id, path, other, receiver);
      hooks.push(hook);
      return hook;
    });
    // A slow or broken receiver of this test must not delay the next one.
    await receiver.online();
    for (const hook of hooks) receiver.answer(hook.path);
  },
  replay: async ({}, use) => {
    let session: WebSession | undefined;
    await use(async (hook, uuid) => {
      session ??= await WebSession.login('alice', PASSWORD);
      const response = await session.post(`${hook.page}/replay/${uuid}`);
      expect(response.status, 'answer to the replay').toBe(303);
    });
  },
});

export const receiverUrl = (path: string) => `http://host.docker.internal:${config.webhookPort}${path}`;
export const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/** Short names for the actions on issues that the tests need. */
export function issues(api: Api, repo: string) {
  const base = `/repos/${repo}/issues`;
  return {
    create: (fields: object = {}) => api.ok('POST', base, { title: 'Printer is offline', body: 'Since this morning', ...fields }),
    edit: (number: number, fields: object) => api.ok('PATCH', `${base}/${number}`, fields),
    close: (number: number) => api.ok('PATCH', `${base}/${number}`, { state: 'closed' }),
    reopen: (number: number) => api.ok('PATCH', `${base}/${number}`, { state: 'open' }),
    comment: (number: number, body: string) => api.ok('POST', `${base}/${number}/comments`, { body }),
    editComment: (id: number, body: string) => api.ok('PATCH', `${base}/comments/${id}`, { body }),
    deleteComment: (id: number) => api.ok('DELETE', `${base}/comments/${id}`),
    remove: (number: number) => api.ok('DELETE', `${base}/${number}`),
  };
}
