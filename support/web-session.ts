import { baseURL } from '../environment/config.ts';

/** A browser-like session for actions that Gitea only offers in the web interface. */
export class WebSession {
  private readonly cookies = new Map<string, string>();

  static async login(user: string, password: string): Promise<WebSession> {
    const session = new WebSession();
    await session.request('GET', '/user/login');
    const response = await session.post('/user/login', { user_name: user, password });
    if (response.status !== 303) throw new Error(`Login of ${user} answered ${response.status}`);
    return session;
  }

  async get(path: string): Promise<Response> {
    return this.request('GET', path);
  }

  async post(path: string, fields: Record<string, string> = {}): Promise<Response> {
    const csrf = decodeURIComponent(this.cookies.get('_csrf') ?? '');
    return this.request('POST', path, new URLSearchParams({ _csrf: csrf, ...fields }), { 'X-Csrf-Token': csrf });
  }

  async postJson(path: string, body: unknown): Promise<Response> {
    const csrf = decodeURIComponent(this.cookies.get('_csrf') ?? '');
    return this.request('POST', path, JSON.stringify(body), { 'X-Csrf-Token': csrf, 'Content-Type': 'application/json' });
  }

  private async request(method: string, path: string, body?: BodyInit, headers: Record<string, string> = {}): Promise<Response> {
    const response = await fetch(`${baseURL}${path}`, {
      method,
      body,
      redirect: 'manual',
      headers: { ...headers, Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') },
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, ...value] = line.split(';')[0].split('=');
      this.cookies.set(name, value.join('='));
    }
    return response;
  }
}
