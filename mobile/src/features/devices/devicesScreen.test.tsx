import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const LIST = 'GET /v1/account/devices';
const SIGN_OUT = 'DELETE /v1/account/devices/s2';
const PHONE = {
  id: 's1',
  model: 'Pixel 9',
  platform: 'android',
  location: null,
  signedInAt: '2026-12-01T04:30:00.000Z',
  lastActiveAt: '2026-12-20T04:30:00.000Z',
  isCurrent: true,
};
const TABLET = {
  ...PHONE,
  id: 's2',
  model: 'Galaxy Tab',
  location: 'Hyderabad, IN',
  isCurrent: false,
};
const list = (...devices: object[]) => ({ body: { devices } });

let server: ReturnType<typeof startFakeServer>;

async function open(routes: Parameters<typeof startFakeServer>[0]) {
  server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'unlocked', hasOpened: true, isCovered: false });
  await renderRouter('./src/app', { initialUrl: '/devices' });
}
const press = async (name: string) =>
  await fireEvent.press(await screen.findByRole('button', { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();

beforeEach(() => stored.clear());
afterEach(() => expect(server.unexpected).toEqual([]));

it('signs out a lost device after asking, but not the one in use', async () => {
  await open({ [LIST]: [list(PHONE, TABLET), list(PHONE)], [SIGN_OUT]: { status: 204 } });
  await see('This is the device you are using now.');
  await see('Near Hyderabad, IN');
  expect(screen.queryByRole('button', { name: 'Sign out Pixel 9' })).toBeNull();

  await press('Sign out Galaxy Tab');
  await see(/^Galaxy Tab is signed out at once/);
  await press('Keep it signed in');
  expect(server.to('/v1/account/devices/s2')).toEqual([]);

  await press('Sign out Galaxy Tab');
  await press('Yes, sign it out');

  await waitFor(() => expect(screen.queryByText('Galaxy Tab')).toBeNull());
  await see('Pixel 9');
  expect(server.to('/v1/account/devices/s2')).toHaveLength(1);
});

it('says so when it did not work, and keeps the device in the list', async () => {
  await open({ [LIST]: list(PHONE, TABLET), [SIGN_OUT]: 'offline' });
  await press('Sign out Galaxy Tab');
  await press('Yes, sign it out');

  await see(/could not reach the hospital/);
  await see('Galaxy Tab');
});
