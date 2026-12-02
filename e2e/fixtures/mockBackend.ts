import { test as base, expect, type Page, type Route } from '@playwright/test';

/**
 * Mocked Supabase backend for the e2e suite. The app is built with VITE_SUPABASE_URL=http://mock.local, every request
 * to that host is answered here (page.route), and a fake session is injected in localStorage, so no real network
 * and no real credentials are involved. Realtime websockets simply fail to connect, which the app tolerates.
 */

export const MOCK_ORIGIN = 'http://mock.local';
export const USER_EMAIL = 'natsume@example.com';

const NOW = Date.now();
const iso = (offsetMs = 0) => new Date(NOW + offsetMs).toISOString();

const profile = (id: string, username: string) => ({
  id, username, discriminator: id === 'u1' ? '8049' : '1234', avatar_url: null, banner_url: null, bio: null,
  pronouns: null, status: 'online', custom_status: null, created_at: iso(-86_400_000),
});
export const ME = profile('u1', 'Natsume');
export const OTHER = profile('u2', 'Kira');
const PROFILES = [ME, OTHER];

const SERVER = { id: 's1', name: 'My First Server', icon_url: null, owner_id: 'u1', created_at: iso(-86_400_000) };
const CHANNELS = [
  { id: 'c1', server_id: 's1', name: 'general', type: 'text', topic: null, position: 0, created_at: iso(-86_400_000) },
  { id: 'c2', server_id: 's1', name: 'announcements', type: 'text', topic: null, position: 1, created_at: iso(-86_400_000) },
  { id: 'c3', server_id: 's1', name: 'General Voice', type: 'voice', topic: null, position: 2, created_at: iso(-86_400_000) },
];

export interface MockMessage {
  id: string; channel_id: string; user_id: string; content: string; edited: boolean; created_at: string;
  profiles: { username: string; discriminator: string; avatar_url: null; status: string };
}

export function makeMessage(id: string, channelId: string, author: typeof ME, content: string, offsetMs: number): MockMessage {
  return {
    id, channel_id: channelId, user_id: author.id, content, edited: false, created_at: iso(offsetMs),
    profiles: { username: author.username, discriminator: author.discriminator, avatar_url: null, status: 'online' },
  };
}

const MIN = 60_000;
/** Default conversation of #general: 2 grouped messages by me, one 10 minutes later, then one by someone else. */
const defaultMessages = (): Record<string, MockMessage[]> => ({
  c1: [
    makeMessage('m1', 'c1', ME, 'first message', -30 * MIN),
    makeMessage('m2', 'c1', ME, 'second message, one minute later', -29 * MIN),
    makeMessage('m3', 'c1', ME, 'third message, ten minutes later', -19 * MIN),
    makeMessage('m4', 'c1', OTHER, 'hello from Kira', -18 * MIN),
  ],
  c2: [],
});

export class MockBackend {
  messages = defaultMessages();
  /** When true every list request on `messages` answers 500. */
  failMessages = false;
  requests: string[] = [];
  private insertCounter = 0;

  constructor(readonly page: Page) {}

  async install() {
    await this.page.addInitScript(([email]) => {
      const exp = Math.floor(Date.now() / 1000) + 36_000;
      const user = {
        id: 'u1', aud: 'authenticated', role: 'authenticated', email, user_metadata: { username: 'Natsume' },
        app_metadata: {}, created_at: new Date().toISOString(),
      };
      localStorage.setItem('sb-mock-auth-token', JSON.stringify({
        access_token: 'x.y.z', refresh_token: 'r', token_type: 'bearer', expires_in: 36_000, expires_at: exp, user,
      }));
    }, [USER_EMAIL]);
    await this.page.route(`${MOCK_ORIGIN}/**`, route => this.handle(route));
  }

  /** Opens the app and waits for the channel list. */
  async openApp() {
    await this.page.goto('/channels');
    await expect(this.channelLink('announcements')).toBeVisible();
  }

  channelLink(name: string) {
    return this.page.locator('aside').getByText(name, { exact: true }).first();
  }

  /** Newest first, honouring the few PostgREST filters the app uses on `messages`. */
  private filterMessages(channelId: string, params: URLSearchParams): MockMessage[] {
    let rows = (this.messages[channelId] ?? []).slice();
    const eq = (key: string) => (params.get(key)?.startsWith('eq.') ? params.get(key)!.slice(3) : null);
    const content = eq('content');
    const userId = eq('user_id');
    const gte = params.get('created_at')?.startsWith('gte.') ? params.get('created_at')!.slice(4) : null;
    if (content !== null) rows = rows.filter(m => m.content === content);
    if (userId !== null) rows = rows.filter(m => m.user_id === userId);
    if (gte !== null) rows = rows.filter(m => m.created_at >= gte);
    rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    const limit = Number(params.get('limit'));
    return limit > 0 ? rows.slice(0, limit) : rows;
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    const cors = {
      'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*',
      'content-type': 'application/json',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    this.requests.push(`${req.method()} ${url.pathname}`);

    const wantsObject = (req.headers()['accept'] ?? '').includes('object+json');
    let body: unknown = [];

    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.replace('/rest/v1/', '');
      const select = url.searchParams.get('select') ?? '';
      const channelId = (url.searchParams.get('channel_id') ?? '').replace('eq.', '');

      if (table === 'messages' && req.method() === 'POST') {
        const input = JSON.parse(req.postData() ?? '{}') as { channel_id: string; user_id: string; content: string };
        const row = makeMessage(`srv${++this.insertCounter}`, input.channel_id, ME, input.content, 0);
        row.created_at = new Date().toISOString();
        (this.messages[input.channel_id] ??= []).push(row);
        body = row;
      } else if (table === 'messages') {
        if (this.failMessages && channelId) {
          return route.fulfill({ status: 500, headers: cors, body: JSON.stringify({ message: 'boom', code: 'XX000' }) });
        }
        // Thread summary / reply lookups ask for other columns: nothing to return.
        body = select.includes('profiles:user_id') && channelId ? this.filterMessages(channelId, url.searchParams) : [];
      } else if (table === 'profiles') {
        const id = url.searchParams.get('id');
        body = id?.startsWith('eq.') ? PROFILES.filter(p => p.id === id.slice(3)) : PROFILES;
      } else if (table === 'server_members' && select.includes('servers')) {
        body = [{ servers: SERVER }];
      } else if (table === 'server_members') {
        body = PROFILES.map((p, i) => ({
          id: `mm${i}`, server_id: 's1', user_id: p.id, role: i === 0 ? 'owner' : 'member', joined_at: iso(-86_400_000), profiles: p,
        }));
      } else if (table === 'channels') {
        body = CHANNELS;
      } else if (table === 'servers') {
        body = [SERVER];
      } else if (table === 'server_roles') {
        body = [{
          id: 'r0', server_id: 's1', name: '@everyone', color: null, position: 0, permissions: 7555, hoist: false,
          is_default: true, created_at: iso(-86_400_000),
        }];
      }
    } else if (url.pathname.includes('/auth/v1/user')) {
      body = { id: 'u1', email: USER_EMAIL };
    }

    const out = wantsObject ? (Array.isArray(body) ? body[0] : body) : body;
    return route.fulfill({ status: req.method() === 'POST' ? 201 : 200, headers: cors, body: JSON.stringify(out ?? {}) });
  }
}

export const test = base.extend<{ backend: MockBackend; consoleErrors: string[] }>({
  consoleErrors: async ({ page }, provide) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await provide(errors);
  },
  backend: async ({ page, consoleErrors: _consoleErrors }, provide) => {
    const backend = new MockBackend(page);
    await backend.install();
    await provide(backend);
  },
});

export { expect };
