import { createHash } from 'node:crypto';
import http from 'node:http';

/** How the receiver reacts to one delivery. Without a value: status 200 at once. */
export interface Answer {
  status?: number;
  headers?: Record<string, string>;
  delayMs?: number;
  /** Closes the connection instead of answering. */
  drop?: boolean;
  /** Whether the receiver has processed the event. Default: when it answers with 2xx. */
  processed?: boolean;
}

export interface Received {
  /** Position in the order of arrival, over all webhooks. */
  position: number;
  path: string;
  method: string;
  headers: http.IncomingHttpHeaders;
  /** The body exactly as it was sent. */
  raw: Buffer;
  /** The event, also from a form body. Undefined if there is none. */
  payload: any;
  /** The JSON text of the event. */
  text: string;
  uuid: string;
  eventType: string;
  arrivedAt: number;
  processed: boolean;
}

type Behaviour = (delivery: Received) => Answer;

/**
 * A webhook receiver under the control of a test. Every webhook has its own path, so that deliveries of
 * other tests are never mixed in. It keeps a journal of everything that arrives and does not interpret
 * it. It is NOT a model of the production receiver, whose behaviour is unknown.
 */
export class WebhookReceiver {
  readonly journal: Received[] = [];
  private readonly behaviours = new Map<string, Behaviour>();
  private server?: http.Server;
  private readonly port: number;

  constructor(port: number) {
    this.port = port;
  }

  /** From now on, deliveries to this path are answered like this. */
  answer(path: string, behaviour: Behaviour | Answer = {}): void {
    this.behaviours.set(path, typeof behaviour === 'function' ? behaviour : () => behaviour);
  }

  received(path: string): Received[] {
    return this.journal.filter((delivery) => delivery.path === path);
  }

  async online(): Promise<void> {
    if (this.server) return;
    this.server = http.createServer((request, response) => this.serve(request, response));
    await new Promise<void>((resolve, reject) => this.server!.once('error', reject).listen(this.port, '0.0.0.0', resolve));
  }

  /** Nothing listens on the port any more. Connections are refused. */
  async offline(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    server?.closeAllConnections();
    if (server) await new Promise((resolve) => server.close(resolve));
  }

  private serve(request: http.IncomingMessage, response: http.ServerResponse): void {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const raw = Buffer.concat(chunks);
      const isForm = request.headers['content-type'] === 'application/x-www-form-urlencoded';
      const text = isForm ? (new URLSearchParams(raw.toString()).get('payload') ?? '') : raw.toString();
      const delivery: Received = {
        position: this.journal.length + 1, path: request.url!, method: request.method!, headers: request.headers, raw, text,
        payload: text ? JSON.parse(text) : undefined,
        uuid: String(request.headers['x-gitea-delivery']), eventType: String(request.headers['x-gitea-event-type']),
        arrivedAt: Date.now(), processed: false,
      };
      this.journal.push(delivery);
      const { status = 200, headers, delayMs = 0, drop, processed } = this.behaviours.get(delivery.path)?.(delivery) ?? {};
      delivery.processed = processed ?? (!drop && status >= 200 && status < 300 && text !== '');
      setTimeout(() => {
        if (drop) request.socket.destroy();
        else if (!response.destroyed) response.writeHead(status, headers).end('answer of the test receiver');
      }, delayMs);
    });
  }
}

/** The journal in the form that sql/integration/07-received-vs-records.sql expects. */
export function journalForSql(deliveries: Received[]): string {
  return JSON.stringify(deliveries.filter((d) => d.processed).map((d) => ({
    position: d.position, uuid: d.uuid, md5: createHash('md5').update(d.text).digest('hex'),
    issue_id: d.payload.issue?.id ?? null, action: d.payload.action ?? null, state: d.payload.issue?.state ?? null,
  })));
}
