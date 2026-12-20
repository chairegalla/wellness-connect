import * as Sentry from '@sentry/react-native';
import * as Network from 'expo-network';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { startFakeServer } from '@/testing/fakeServer';
import type * as Phone from '../../__mocks__/expo-network';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));

jest.mock('@sentry/react-native', () => ({
  ...jest.requireActual('@sentry/react-native'),
  captureException: jest.fn(),
}));

/** A card of the home screen that can be made to crash. */
const mockCard = { isBroken: false };
jest.mock('@/features/home/NewReports', () => ({
  NewReports: () => {
    if (mockCard.isBroken) throw new Error('secret detail');
    return null;
  },
}));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const phone = Network as unknown as typeof Phone;
const BILLS = 'GET /v1/bills';
const REPORTS = 'GET /v1/reports';
const OFFLINE = 'You are offline. You can still see what was loaded before.';
const UNAVAILABLE = {
  status: 503,
  body: { code: 'HOSPITAL_UNAVAILABLE', message: 'Internal detail of the HIS' },
};
const report = {
  reportId: 'r-1',
  title: 'Lipid Profile',
  status: 'final',
  collectedAt: '2026-01-10T04:00:00Z',
  expectedAt: null,
  reportedAt: '2026-01-11T04:00:00Z',
  canDownload: true,
  needsUnlock: false,
  doctor: null,
  branch: null,
};

async function open(path: string, routes: Parameters<typeof startFakeServer>[0] = {}) {
  const server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: path });
  return server;
}

const setConnected = (isConnected: boolean) => act(async () => phone.setConnected(isConnected));

afterEach(() => {
  phone.setConnected(true);
  jest.restoreAllMocks();
});

describe('without a connection', () => {
  it('says so, and keeps showing what was loaded', async () => {
    await open('/records', { [REPORTS]: { body: [report] } });
    expect(await screen.findByText('Lipid Profile')).toBeOnTheScreen();
    expect(screen.queryByText(OFFLINE)).toBeNull();

    await setConnected(false);
    expect(screen.getByText(OFFLINE)).toBeOnTheScreen();
    expect(screen.getByText('Lipid Profile')).toBeOnTheScreen();

    await setConnected(true);
    expect(screen.queryByText(OFFLINE)).toBeNull();
  });

  it('never keeps loading, turns off what needs the network, and loads when it is back', async () => {
    phone.setConnected(false);
    await open('/records', { [REPORTS]: ['offline', 'offline', { body: [report] }] });
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 });
    expect(retry).toBeDisabled();

    await setConnected(true);
    expect(await screen.findByText('Lipid Profile')).toBeOnTheScreen();
  });
});

describe('when a hospital system is down', () => {
  it('only its own feature is unavailable, and can be tried again', async () => {
    await open('/records', {
      [REPORTS]: [UNAVAILABLE, UNAVAILABLE, { body: [report] }],
      [BILLS]: { body: { outstanding: [], paid: [] } },
    });
    const text = /hospital's system is not available right now/;
    expect(await screen.findByText(text, {}, { timeout: 5000 })).toBeOnTheScreen();
    expect(screen.queryByText(/Internal detail/)).toBeNull();

    await fireEvent.press(screen.getByText('Home'));
    expect(await screen.findByRole('button', { name: 'Book a visit' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByText('Records'));
    expect(await screen.findByText('Lipid Profile')).toBeOnTheScreen();
  });
});

describe('a screen that crashes', () => {
  it('is replaced by a message, is reported, and can be tried again', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockCard.isBroken = true;
    await open('/');
    expect(await screen.findByText('Something went wrong')).toBeOnTheScreen();
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Emergency call' })).toBeOnTheScreen();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    // The other tabs still work.
    expect(screen.getByText('Records')).toBeOnTheScreen();

    mockCard.isBroken = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Quick actions')).toBeOnTheScreen();
  });
});
