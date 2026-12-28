import type { Api } from './api.ts';
import { reconcile } from './reconciliation.ts';

interface Issue {
  issue_id: number;
  number: number;
  title: string;
  state: string;
  /** Seconds since 1970, null without a due date. */
  due: number | null;
}

/**
 * A copy of the issues of one repository, kept the way that docs/integration recommends: the API of
 * Gitea is the only source, an event is only a hint to read the issue again.
 *
 * It exists to check that the recommendation works. It is NOT the production receiver.
 */
export class IssueMirror {
  readonly issues = new Map<number, Issue>();
  requests = 0;
  private readonly api: Api;
  private readonly repo: string;
  /** Reads of the same issue run one after the other, so an older answer never replaces a newer one. */
  private readonly running = new Map<number, Promise<void>>();

  constructor(api: Api, repo: string) {
    this.api = api;
    this.repo = repo;
  }

  /** After an event: read this issue again. The content of the event is not used. */
  refresh(number: number): Promise<void> {
    const next = (this.running.get(number) ?? Promise.resolve()).then(async () => {
      this.requests++;
      const { status, body } = await this.api.get(`/repos/${this.repo}/issues/${number}`);
      if (status === 200) this.store(body);
      else if (status === 404) this.issues.delete(number);
      else throw new Error(`Issue ${number}: status ${status}`);
    });
    this.running.set(number, next);
    return next;
  }

  /** Reads the issues that changed since this time. Does not notice deleted issues. */
  async readChanges(since: Date): Promise<number[]> {
    const changed = await this.list(`&since=${encodeURIComponent(since.toISOString())}`);
    changed.forEach((issue) => this.store(issue));
    return changed.map((issue) => issue.number).sort((a, b) => a - b);
  }

  /** Reads all issues and removes the deleted ones. */
  async readAll(): Promise<void> {
    const all = await this.list('');
    this.issues.clear();
    all.forEach((issue) => this.store(issue));
  }

  /** Compares the copy with the database, independently of the API. */
  differences(hook: number): Promise<any[]> {
    return reconcile('08-mirror-vs-records', hook, [], [...this.issues.values()]);
  }

  /** Reads pages until one is empty, because the server decides about the largest page. */
  private async list(filter: string): Promise<any[]> {
    const found: any[] = [];
    for (let page = 1; ; page++) {
      this.requests++;
      const items = await this.api.ok('GET', `/repos/${this.repo}/issues?type=issues&state=all&limit=50&page=${page}${filter}`);
      if (items.length === 0) return found;
      found.push(...items);
    }
  }

  private store(issue: any): void {
    const due = issue.due_date ? Date.parse(issue.due_date) / 1000 : null;
    this.issues.set(issue.number, { issue_id: issue.id, number: issue.number, title: issue.title, state: issue.state, due });
  }
}
