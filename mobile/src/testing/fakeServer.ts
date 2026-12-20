type Reply = { status?: number; body?: unknown } | 'offline';
type Call = {
  method: string;
  path: string;
  body: unknown;
  authorization?: string;
  profileId?: string;
  stepUp?: string;
  deviceId?: string;
};
type Handler = Reply | ((call: Call) => Reply | Promise<Reply>);

/** What the app asks for on its own everywhere. Only a test that sets such a route sees its calls. */
const DEFAULTS: Record<string, Reply> = {
  'GET /v1/app-config': 'offline',
  'POST /v1/auth/step-up/setup': { status: 204 },
  'GET /v1/notifications': { body: { notifications: [], unreadCount: 0, nextBefore: null } },
  'GET /v1/appointments': { body: { upcoming: [], past: [] } },
  'GET /v1/bills': { body: { outstanding: [], paid: [] } },
  'GET /v1/deposits': { body: { deposits: [] } },
  'GET /v1/pharmacy/branches': { body: [] },
  'GET /v1/pharmacy/orders': { body: { open: [], past: [] } },
  'GET /v1/reports': { body: [] },
  'GET /v1/medications': { body: [] },
  'GET /v1/medications/doses': { body: [] },
};

/**
 * Answers the app's requests in tests. Each route is written as `POST /v1/path`. A list of replies
 * is used in order and its last one repeats. A request to any other route fails the test.
 */
export function startFakeServer(routes: Record<string, Handler | Handler[]>) {
  const calls: Call[] = [];
  const unexpected: string[] = [];
  const served = new Map<string, number>();

  globalThis.fetch = jest.fn(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    const method = init.method ?? 'GET';
    const route = `${method} ${path}`;
    const headers = init.headers as Record<string, string>;
    const call: Call = {
      method,
      path,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
      authorization: headers.Authorization,
      profileId: headers['X-Profile-Id'],
      stepUp: headers['X-Step-Up'],
      deviceId: headers['X-Device-Id'],
    };
    const isDefault = !(route in routes) && route in DEFAULTS;
    if (!isDefault) calls.push(call);
    const count = served.get(route) ?? 0;
    served.set(route, count + 1);
    const handlers = routes[route] ?? DEFAULTS[route];
    const handler = Array.isArray(handlers)
      ? handlers[Math.min(count, handlers.length - 1)]
      : handlers;
    if (!handler) {
      unexpected.push(route);
      throw new Error(`No fake answer for ${route}`);
    }
    const reply = typeof handler === 'function' ? await handler(call) : handler;
    if (reply === 'offline') throw new TypeError('Network request failed');
    const { status = 200, body } = reply;
    return {
      ok: status < 300,
      status,
      arrayBuffer: async () => new TextEncoder().encode(String(body)).buffer,
      json: async () => {
        if (body === undefined) throw new SyntaxError('No body');
        return body;
      },
    };
  }) as unknown as typeof fetch;

  return {
    calls,
    unexpected,
    to: (path: string) => calls.filter((call) => call.path === path),
  };
}

export const signedInBody = {
  accessToken: 'access-1',
  accessTokenExpiresInSeconds: 900,
  refreshToken: 'refresh-1',
  accountId: 'account-1',
  profile: { id: 'profile-1', hisPatientId: 'MRN-100234', fullName: 'Asha Rao' },
};
