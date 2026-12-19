import { z } from 'zod';
import { useSessionStore } from '@/store/session';
import * as secureStore from '@/testing/fakeSecureStore';
import { signedInBody, startFakeServer } from '@/testing/fakeServer';
import { ApiError, apiCommand, apiRequest, publicRequest } from './api';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));

const schema = z.object({ value: z.number() });
const newTokens = {
  accessToken: 'access-2',
  accessTokenExpiresInSeconds: 900,
  refreshToken: 'refresh-2',
};
const accepts =
  (token: string) =>
  ({ authorization }: { authorization?: string }) =>
    authorization === `Bearer ${token}`
      ? { body: { value: 1 } }
      : { status: 401, body: { code: 'SESSION_ENDED' } };

const savedSession = () => JSON.parse(secureStore.stored.get('session') ?? 'null');

beforeEach(async () => {
  secureStore.stored.clear();
  await useSessionStore.getState().start(signedInBody);
});

describe('requests', () => {
  it('reports the error code the server gave', async () => {
    startFakeServer({
      'GET /x': { status: 400, body: { code: 'OTP_INCORRECT', attemptsRemaining: 3 } },
    });
    const error = (await publicRequest('/x', schema).catch((e) => e)) as ApiError;
    expect(error).toMatchObject({ status: 400, code: 'OTP_INCORRECT' });
    expect(error.body?.attemptsRemaining).toBe(3);
  });

  it('has no status when the server cannot be reached', async () => {
    startFakeServer({ 'GET /x': 'offline' });
    const error = (await publicRequest('/x', schema).catch((e) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBeUndefined();
  });

  it('gives up on a server that does not answer', async () => {
    globalThis.fetch = jest.fn(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal))),
    ) as unknown as typeof fetch;
    await expect(publicRequest('/x', schema, { timeoutMs: 10 })).rejects.toBeInstanceOf(ApiError);
  });

  it('never sends the access token to endpoints that need no sign-in', async () => {
    const server = startFakeServer({ 'GET /x': { body: { value: 1 } } });
    await publicRequest('/x', schema);
    expect(server.calls[0]?.authorization).toBeUndefined();
  });
});

describe('signed-in requests', () => {
  it('renews an expired access token once for calls made together', async () => {
    const server = startFakeServer({
      'GET /a': accepts('access-2'),
      'GET /b': accepts('access-2'),
      'POST /v1/auth/refresh': { body: newTokens },
    });

    await expect(
      Promise.all([apiRequest('/a', schema), apiRequest('/b', schema)]),
    ).resolves.toEqual([{ value: 1 }, { value: 1 }]);

    expect(server.to('/v1/auth/refresh').map(({ body }) => body)).toEqual([
      { refreshToken: 'refresh-1' },
    ]);
    expect(savedSession()).toEqual({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      accountId: 'account-1',
      profileId: 'profile-1',
    });
  });

  it('signs out when the server has ended the session', async () => {
    startFakeServer({
      'GET /a': { status: 401 },
      'POST /v1/auth/refresh': { status: 401, body: { code: 'SESSION_ENDED' } },
    });
    await expect(apiRequest('/a', schema)).rejects.toMatchObject({ status: 401 });
    expect(useSessionStore.getState()).toMatchObject({
      status: 'signedOut',
      endedBecause: 'expired',
    });
    expect(savedSession()).toBeNull();
  });

  it.each([['offline'], [{ status: 503 }]] as const)(
    'stays signed in when renewing fails for another reason',
    async (reply) => {
      startFakeServer({ 'GET /a': { status: 401 }, 'POST /v1/auth/refresh': reply });
      await expect(apiRequest('/a', schema)).rejects.toBeInstanceOf(ApiError);
      expect(useSessionStore.getState().status).toBe('signedIn');
      expect(savedSession()).toMatchObject({ refreshToken: 'refresh-1' });
    },
  );

  it('does not bring back a session that ended during the renewal', async () => {
    startFakeServer({
      'GET /a': { status: 401 },
      'POST /v1/auth/refresh': async () => {
        await useSessionStore.getState().end();
        return { body: newTokens };
      },
    });
    await expect(apiRequest('/a', schema)).rejects.toBeInstanceOf(ApiError);
    expect(useSessionStore.getState()).toMatchObject({ status: 'signedOut', endedBecause: null });
    expect(savedSession()).toBeNull();
  });

  it('accepts an answer with no content', async () => {
    startFakeServer({ 'POST /a': { status: 204 } });
    await expect(apiCommand('/a', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('sends nothing without a session', async () => {
    await useSessionStore.getState().end();
    const server = startFakeServer({});
    await expect(apiRequest('/a', schema)).rejects.toMatchObject({ status: 401 });
    expect(server.calls).toEqual([]);
  });
});

describe('stored session', () => {
  const restored = async () => {
    useSessionStore.setState({ status: 'loading', session: null, activeProfileId: null });
    await useSessionStore.getState().restore();
    return useSessionStore.getState();
  };

  it('is read back when the app starts', async () => {
    expect(await restored()).toMatchObject({ status: 'signedIn', activeProfileId: 'profile-1' });
  });

  it('holds no name or hospital ID', () => {
    expect(secureStore.stored.get('session')).not.toMatch(/Asha|MRN/);
  });

  it('is ignored when it cannot be read', async () => {
    secureStore.stored.set('session', '{"broken');
    expect((await restored()).status).toBe('signedOut');
    secureStore.getItemAsync.mockRejectedValueOnce(new Error('key lost'));
    expect((await restored()).status).toBe('signedOut');
  });

  it('is removed rather than left with a used refresh token when saving fails', async () => {
    secureStore.setItemAsync.mockRejectedValueOnce(new Error('full'));
    await useSessionStore.getState().replaceTokens(newTokens);
    expect(useSessionStore.getState().session?.refreshToken).toBe('refresh-2');
    expect(savedSession()).toBeNull();
  });
});
