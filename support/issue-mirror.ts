import type { Reply } from './api.ts';
import { reconcile } from './reconciliation.ts';

interface Issue {
  issue_id: number;
  number: number;
  title: string;
  state: string;
  /** Seconds since 1970, null without a due date. */
  due: number | null;
}

/** The only part of the API that is needed. Tests replace it to simulate failures and slow answers. */
export interface Reader {
  get(path: string): Promise<Reply>;
}

/**
 * A copy of the issues of one repository, kept the way that docs/integration recommends: the API of
 * Gitea is the only source, an event is only a hint to read the issue again.
 *
 * Rules that keep it correct:
 * - Reads of the same issue run one after the other. A failed read does not affect the next one.
 * - The answers of two reads that overlapped in time cannot be ordered, because `updated_at` has only
 *   seconds. So the second answer is not used, and the issue is read again.
 * - An issue that is missing in a complete read is only removed after a read of its own.
 *
 * It exists to check that the recommendation works. It is NOT the production receiver.
 */
export class IssueMirror {
  readonly issues = new Map<number, Issue>();
  requests = 0;
  private readonly api: Reader;
  private readonly repo: string;
  private readonly timeoutMs: number;
  /** Counts the beginnings and ends of reads. Independent of clocks. */
  private step = 0;
  /** When the last accepted read of an issue ended. Also for deleted issues. */
  private readonly acceptedAt = new Map<number, number>();
  private readonly running = new Map<number, Promise<void>>();

  constructor(api: Reader, repo: string, timeoutMs = 10_000) {
    this.api = api;
    this.repo = repo;
    this.timeoutMs = timeoutMs;
  }

  /**
   * After an event: read this issue again. The content of the event is not used. Rejects when the read
   * fails. The issue is then corrected by its next event or by the next read of the changes.
   */
  refresh(number: number): Promise<void> {
    const previous = this.running.get(number) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => this.read(number));
    this.running.set(number, next);
    return next;
  }

  /**
   * Reads the issues that changed since this time and returns their numbers. Does not notice deleted
   * issues. After a failure the copy is unchanged, and the caller must repeat it with the same time.
   */
  async readChanges(since: Date): Promise<number[]> {
    const began = ++this.step;
    const changed = await this.list(`&since=${encodeURIComponent(since.toISOString())}`);
    await this.acceptList(changed, began);
    return changed.map((issue) => issue.number).sort((a, b) => a - b);
  }

  /** Reads all issues and removes the deleted ones. After a failed list the copy is unchanged. */
  async readAll(): Promise<void> {
    const began = ++this.step;
    const all = await this.list('');
    const listed = new Set(all.map((issue) => issue.number));
    await this.acceptList(all, began);
    for (const number of [...this.issues.keys()]) if (!listed.has(number)) await this.refresh(number);
  }

  /** Compares the copy with the database, independently of the API. */
  differences(hook: number): Promise<any[]> {
    return reconcile('08-mirror-vs-records', hook, [], [...this.issues.values()]);
  }

  private async read(number: number): Promise<void> {
    for (;;) {
      const began = ++this.step;
      const { status, body } = await this.request(`/repos/${this.repo}/issues/${number}`);
      if (status !== 200 && status !== 404) throw new Error(`Issue ${number}: status ${status}`);
      if (this.accept(number, began, status === 200 ? body : undefined)) return;
    }
  }

  private async acceptList(items: any[], began: number): Promise<void> {
    const overlapped = items.filter((issue) => !this.accept(issue.number, began, issue));
    for (const issue of overlapped) await this.refresh(issue.number);
  }

  /** Stores an answer, unless another read of this issue ended after this one had begun. */
  private accept(number: number, began: number, issue: any): boolean {
    if ((this.acceptedAt.get(number) ?? 0) > began) return false;
    this.acceptedAt.set(number, ++this.step);
    if (!issue) this.issues.delete(number);
    else {
      const due = issue.due_date ? Date.parse(issue.due_date) / 1000 : null;
      this.issues.set(number, { issue_id: issue.id, number, title: issue.title, state: issue.state, due });
    }
    return true;
  }

  /** Reads pages until one is empty, because the server decides about the largest page. */
  private async list(filter: string): Promise<any[]> {
    const found: any[] = [];
    for (let page = 1; ; page++) {
      const { status, body } = await this.request(`/repos/${this.repo}/issues?type=issues&state=all&limit=50&page=${page}${filter}`);
      if (status !== 200) throw new Error(`List of issues, page ${page}: status ${status}`);
      if (body.length === 0) return found;
      found.push(...body);
    }
  }

  /** Without a time limit, one request that never ends would block all later reads of the issue. */
  private async request(path: string): Promise<Reply> {
    this.requests++;
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`No answer within ${this.timeoutMs} ms`)), this.timeoutMs);
    });
    try {
      return await Promise.race([this.api.get(path), limit]);
    } finally {
      clearTimeout(timer);
    }
  }
}
