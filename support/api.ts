import { baseURL } from '../environment/config.ts';

export interface Reply {
  status: number;
  body: any;
}

/** Gitea REST API as one user. Without a token the requests are anonymous. */
export class Api {
  private readonly authorization?: string;

  constructor(authorization?: string) {
    this.authorization = authorization;
  }

  static withToken(token: string): Api {
    return new Api(`token ${token}`);
  }

  static withPassword(user: string, password: string): Api {
    return new Api(`Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`);
  }

  async raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const isBinary = body instanceof Uint8Array || body instanceof FormData;
    return fetch(path.startsWith('http') ? path : `${baseURL}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(this.authorization ? { Authorization: this.authorization } : {}),
        ...(body !== undefined && !isBinary ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : isBinary ? (body as BodyInit) : JSON.stringify(body),
    });
  }

  /** Sends a request to /api/v1 and returns status and body, whatever the status is. */
  async send(method: string, path: string, body?: unknown): Promise<Reply> {
    const response = await this.raw(method, `/api/v1${path}`, body);
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = text === '' ? null : JSON.parse(text);
    } catch {
      // Raw file contents and some errors are not JSON.
    }
    return { status: response.status, body: parsed };
  }

  /** Like send(), but every status other than 2xx is an error. For preparing data. */
  async ok(method: string, path: string, body?: unknown): Promise<any> {
    const reply = await this.send(method, path, body);
    if (reply.status < 200 || reply.status > 299) {
      throw new Error(`${method} ${path} answered ${reply.status}: ${JSON.stringify(reply.body).slice(0, 300)}`);
    }
    return reply.body;
  }

  get = (path: string) => this.send('GET', path);
}

export function upload(name: string, content: string | Uint8Array): FormData {
  const form = new FormData();
  form.append('attachment', new Blob([content as BlobPart]), name);
  return form;
}
