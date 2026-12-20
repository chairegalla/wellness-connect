import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { apiCommand } from '@/lib/api';
import { currentPass, useStepUpStore } from '@/lib/stepUp';
import { useSessionStore } from '@/store/session';
import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from '@/testing/fakeBiometrics';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';
import { useLockStore } from './lockStore';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const PIN = '2580';
const STEP_UP = 'POST /v1/auth/step-up';
const SETUP = 'POST /v1/auth/step-up/setup';
const PASS = { body: { token: 'pass', expiresInSeconds: 300 } };
const TITLE = 'Confirm that it is you';
/** Something sensitive, which the server allows only with the pass. */
const SENSITIVE: Routes = {
  'POST /v1/a': ({ stepUp }) => (stepUp === 'pass' ? { status: 204 } : required),
  'POST /v1/b': ({ stepUp }) => (stepUp === 'pass' ? { status: 204 } : required),
};
const required = { status: 403, body: { code: 'STEP_UP_REQUIRED', message: 'x' } };

let server: ReturnType<typeof startFakeServer>;

async function open(routes: Routes, usesBiometrics = false) {
  server = startFakeServer({
    ...SENSITIVE,
    'GET /v1/branches': { body: [] },
    [SETUP]: { status: 204 },
    ...routes,
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp(PIN, usesBiometrics);
  stored.set('session', JSON.stringify(session));
  await renderRouter('./src/app', { initialUrl: '/help' });
}

/** Sends it, and says how it ended. */
async function send(path: string): Promise<{ result: string }> {
  const outcome = { result: 'waiting' };
  await act(async () => {
    apiCommand(path, { method: 'POST' }).then(
      () => (outcome.result = 'done'),
      (error) => (outcome.result = error.code ?? 'offline'),
    );
  });
  return outcome;
}
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const typePin = async (pin = PIN) =>
  await fireEvent.changeText(await screen.findByLabelText('4-digit PIN'), pin);
const press = async (name: string) =>
  await fireEvent.press(await screen.findByRole('button', { name }));

beforeEach(() => stored.clear());
afterEach(async () => {
  jest.restoreAllMocks();
  await act(async () => useSessionStore.setState({ status: 'signedOut', session: null }));
  expect(server.unexpected).toEqual([]);
});

it('asks once for everything that waits, and not again while the pass lasts', async () => {
  await open({ [STEP_UP]: PASS });
  const [a, b] = [await send('/v1/a'), await send('/v1/b')];
  await see(TITLE);
  expect([a.result, b.result]).toEqual(['waiting', 'waiting']);

  await typePin();

  await waitFor(() => expect([a.result, b.result]).toEqual(['done', 'done']));
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(server.to('/v1/auth/step-up').map(({ body }) => body)).toEqual([{ pin: PIN }]);
  const again = await send('/v1/a');
  await waitFor(() => expect(again.result).toBe('done'));
  expect(server.to('/v1/auth/step-up')).toHaveLength(1);
});

it('asks again once the pass is over', async () => {
  await open({ [STEP_UP]: PASS });
  await act(async () => useStepUpStore.getState().confirm('pass', 300));
  expect(currentPass()).toBe('pass');
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + 301_000);

  expect(currentPass()).toBeUndefined();
  await send('/v1/a');
  await see(TITLE);
});

it('does nothing when the patient cancels', async () => {
  await open({});
  const a = await send('/v1/a');
  await press('Cancel');

  await waitFor(() => expect(a.result).toBe('STEP_UP_REQUIRED'));
  expect(screen.queryByText(TITLE)).toBeNull();
  expect(server.to('/v1/a')).toHaveLength(1);
});

it('sends the key of the phone after a fingerprint, and never the PIN', async () => {
  await open({ [STEP_UP]: PASS }, true);
  const a = await send('/v1/a');

  await waitFor(() => expect(a.result).toBe('done'));
  const { key } = server.to('/v1/auth/step-up/setup')[0]!.body as { key: string };
  expect(key.length).toBeGreaterThan(32);
  expect(authenticateAsync).toHaveBeenCalled();
  expect(server.to('/v1/auth/step-up')[0]!.body).toEqual({ key });
});

it('lets the patient try again without a connection', async () => {
  await open({ [STEP_UP]: ['offline', PASS] });
  const a = await send('/v1/a');
  await typePin();
  await see(/could not reach the hospital/);
  expect(a.result).toBe('waiting');

  await typePin();
  await waitFor(() => expect(a.result).toBe('done'));
});

it('does not open the fingerprint prompt again by itself after a failure', async () => {
  await open({ [STEP_UP]: ['offline', PASS] }, true);
  authenticateAsync.mockClear();
  const a = await send('/v1/a');
  await see(/could not reach the hospital/);
  expect(authenticateAsync).toHaveBeenCalledTimes(1);

  await press('Use fingerprint or face');
  await waitFor(() => expect(a.result).toBe('done'));
});

it('forgets the pass and the question when the session ends', async () => {
  await open({});
  const a = await send('/v1/a');
  await see(TITLE);
  await act(async () => useSessionStore.getState().end());

  await waitFor(() => expect(a.result).toBe('STEP_UP_REQUIRED'));
  expect(useStepUpStore.getState()).toMatchObject({ pass: null, isAsking: false });
});

it('does not finish choosing a PIN before the server knows it', async () => {
  getEnrolledLevelAsync.mockResolvedValue(SecurityLevel.NONE);
  await open({ [SETUP]: [{ status: 204 }, 'offline', { status: 204 }] });
  await act(async () => useLockStore.setState({ status: 'setup', lock: null }));
  await fireEvent.changeText(await screen.findByLabelText('Choose a 4-digit PIN'), PIN);
  await fireEvent.changeText(await screen.findByLabelText('Enter the PIN again'), PIN);
  await see('Enter the PIN again to try once more.');
  expect(useLockStore.getState().status).toBe('setup');

  await fireEvent.changeText(await screen.findByLabelText('Enter the PIN again'), PIN);
  await waitFor(() => expect(useLockStore.getState().status).toBe('unlocked'));
});
