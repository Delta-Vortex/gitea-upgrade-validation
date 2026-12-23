import { baseURL } from '../environment/config.ts';
import { waitFor } from './process.ts';

export interface RunnerIdentity {
  uuid: string;
  token: string;
}

export interface Task {
  id: string;
  secrets?: Record<string, string>;
  vars?: Record<string, string>;
  workflowPayload?: string;
}

/**
 * A minimal Gitea Actions runner. It speaks the real runner protocol (Connect with JSON), but it does
 * not execute the steps: it takes a job and reports a result. That is enough to test what Gitea does
 * with runs, and it needs no Docker in Docker.
 */
export class StubRunner {
  private readonly identity: RunnerIdentity;

  constructor(identity: RunnerIdentity) {
    this.identity = identity;
  }

  static async register(registrationToken: string, name: string): Promise<RunnerIdentity> {
    const { runner } = await call('Register', { name, token: registrationToken, version: 'stub', labels: ['stub'] });
    return { uuid: runner.uuid, token: runner.token };
  }

  /** The next waiting job, or undefined if none is offered in time. */
  async takeJob(seconds = 20): Promise<Task | undefined> {
    return waitFor('a job is offered', async () => {
      const reply = await call('FetchTask', { tasksVersion: '0' }, this.identity);
      return reply.task as Task | undefined;
    }, seconds, 300).catch((error: Error) => {
      if (error.message.includes('Last error')) throw error;
      return undefined;
    });
  }

  async finish(task: Task, log: string[], result = 'RESULT_SUCCESS'): Promise<void> {
    const now = new Date().toISOString();
    await call('UpdateTask', { state: { id: task.id, startedAt: now } }, this.identity);
    await call('UpdateLog', { taskId: task.id, index: '0', rows: log.map((content) => ({ time: now, content })), noMore: true }, this.identity);
    await call('UpdateTask', { state: { id: task.id, result, startedAt: now, stoppedAt: now } }, this.identity);
  }
}

async function call(method: string, body: unknown, identity?: RunnerIdentity): Promise<any> {
  const response = await fetch(`${baseURL}/api/actions/runner.v1.RunnerService/${method}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(identity ? { 'x-runner-uuid': identity.uuid, 'x-runner-token': identity.token } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Runner call ${method} answered ${response.status}: ${await response.text()}`);
  return response.json();
}
