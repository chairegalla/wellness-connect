import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { AppState, Linking } from 'react-native';
import { useLockStore } from '@/features/lock/lockStore';
import { EMERGENCY_PHONE, STORE_URL } from '@/lib/config';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';
import { isOlder, useAppConfigStore } from './appConfigStore';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const HOUR_MS = 60 * 60_000;
const CONFIG = 'GET /v1/app-config';
const LIST = 'GET /v1/appointments';
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString();
const ALL_ON = {
  telehealth: true,
  payments: true,
  records: true,
  pharmacy: true,
  medications: true,
  insurance: true,
};
const config = (changes: object = {}) => ({
  minimumVersion: '0.0.1',
  recommendedVersion: '0.0.1',
  maintenance: null,
  features: ALL_ON,
  pilotBranchIds: null,
  emergencyPhone: EMERGENCY_PHONE,
  grievanceOfficer: null,
  ...changes,
});
const visit = (changes: object = {}) => ({
  appointmentId: 'AP-1',
  status: 'confirmed',
  mode: 'in-person',
  startsAt: inHours(30),
  endsAt: inHours(30.25),
  doctor: { doctorId: 'DR-004', name: 'Dr. Arjun Reddy', specialty: 'Cardiology' },
  branch: {
    branchId: 'BR-AMP',
    name: 'Wellness Hospitals - Ameerpet',
    city: 'Hyderabad',
    address: 'Ameerpet, Hyderabad',
    phone: '+914000000100',
    emergencyPhone: '+914000000108',
    mapLocation: null,
    departments: [],
  },
  refund: null,
  queueNumber: null,
  hospitalChange: null,
  ...changes,
});

let server: ReturnType<typeof startFakeServer>;

async function open(routes: Routes, { path = '/', isSignedIn = true } = {}) {
  server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  if (isSignedIn) {
    stored.set('session', JSON.stringify(session));
    useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
    useLockStore.setState({ status: 'unlocked', hasOpened: true, isCovered: false });
  } else {
    useSessionStore.setState({ status: 'signedOut', session: null });
  }
  await renderRouter('./src/app', { initialUrl: path });
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const press = async (name: string | RegExp) => await fireEvent.press(await button(name));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const isHere = (name: string) => screen.queryByRole('button', { name }) !== null;

beforeEach(() => {
  stored.clear();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  useAppConfigStore.setState({ config: null, gate: null, dismissedVersion: null });
});
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.restoreAllMocks();
});

describe('the emergency call', () => {
  it.each([['home', true] as const, ['sign-in', false] as const])(
    'dials the number in the app from the %s screen when the backend cannot be reached',
    async (_name, isSignedIn) => {
      await open({ [CONFIG]: 'offline', [LIST]: 'offline' }, { isSignedIn });
      await press('Emergency call');
      expect(Linking.openURL).toHaveBeenCalledWith(`tel:${EMERGENCY_PHONE}`);
    },
  );

  it('dials the number the hospital changed it to', async () => {
    await open({ [CONFIG]: { body: config({ emergencyPhone: '+914000000199' }) } });
    await waitFor(() => expect(useAppConfigStore.getState().config).not.toBeNull());
    await press('Emergency call');
    expect(Linking.openURL).toHaveBeenCalledWith('tel:+914000000199');
  });
});

describe('a version that is too old', () => {
  it('shows only the update screen', async () => {
    await open({ [CONFIG]: { body: config({ minimumVersion: '0.2.0' }) } });

    await see('Please update Wellness Connect');
    expect(isHere('Book a visit')).toBe(false);
    expect(isHere('Emergency call')).toBe(true);
    await press('Update from the store');
    expect(Linking.openURL).toHaveBeenCalledWith(STORE_URL);
  });

  it('is blocked by the saved answer when the app starts offline', async () => {
    stored.set('app-config', JSON.stringify(config({ minimumVersion: '1.0.0' })));
    await open({ [CONFIG]: 'offline' }, { isSignedIn: false });
    await see('Please update Wellness Connect');
  });

  it('compares numbers, not text', () => {
    expect(isOlder('0.9.0', '0.10.0')).toBe(true);
    expect(isOlder('1.0.0', '0.10.9')).toBe(false);
    expect(isOlder('1.2.3', '1.2.3')).toBe(false);
  });
});

describe('a newer recommended version', () => {
  it('is suggested until it is dismissed', async () => {
    await open({ [CONFIG]: { body: config({ recommendedVersion: '0.3.0' }) } });

    await see('A newer version of Wellness Connect is available.');
    await press('Not now');
    expect(screen.queryByText(/newer version/)).toBeNull();
    expect(stored.get('dismissed-update')).toBe('{"version":"0.3.0"}');
  });

  it('is suggested again when there is another one', async () => {
    stored.set('dismissed-update', '{"version":"0.2.0"}');
    await open({ [CONFIG]: { body: config({ recommendedVersion: '0.3.0' }) } });
    await see('A newer version of Wellness Connect is available.');
  });
});

describe('planned maintenance', () => {
  const closed = config({ maintenance: { startsAt: inHours(-1), endsAt: inHours(2) } });

  it('covers the app until the hospital has finished', async () => {
    await open({ [CONFIG]: [{ body: closed }, 'offline', { body: config() }] });

    await see('We are improving the app');
    await see(/^Planned maintenance until: (Today|Tomorrow), .+\. Please try again then\.$/);
    expect(isHere('Emergency call')).toBe(true);
    expect(isHere('Book a visit')).toBe(false);

    await press('Try again');
    await see(/could not reach the hospital/);
    await press('Try again');
    expect(await button('Book a visit')).toBeOnTheScreen();
  });

  it('starts and ends by the clock', async () => {
    jest.useFakeTimers();
    try {
      server = startFakeServer({
        [CONFIG]: { body: config({ maintenance: { startsAt: inHours(1), endsAt: inHours(2) } }) },
      });
      await useAppConfigStore.getState().refresh();
      const gate = () => useAppConfigStore.getState().gate;
      expect(gate()).toBeNull();
      jest.advanceTimersByTime(HOUR_MS);
      expect(gate()).toBe('maintenance');
      jest.advanceTimersByTime(HOUR_MS);
      expect(gate()).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('is noticed when the patient comes back to the app', async () => {
    const listen = jest.spyOn(AppState, 'addEventListener');
    await open({ [CONFIG]: [{ body: config() }, { body: closed }] });
    await button('Book a visit');
    await act(async () => listen.mock.calls.forEach(([, listener]) => listener('active')));
    await see('We are improving the app');
  });
});

describe('a feature that is turned off', () => {
  it('disappears from the home screen and the tabs', async () => {
    await open({
      [CONFIG]: { body: config({ features: { ...ALL_ON, pharmacy: false, records: false } }) },
    });
    await waitFor(() => expect(isHere('Order medicines')).toBe(false));
    expect(isHere('View records')).toBe(false);
    expect(screen.queryByText('Pharmacy')).toBeNull();
    expect(screen.getByText('Appointments')).toBeOnTheScreen();
  });

  it('shows the branch number on a video appointment', async () => {
    await open(
      {
        [CONFIG]: { body: config({ features: { ...ALL_ON, telehealth: false } }) },
        [LIST]: { body: { upcoming: [visit({ mode: 'video' })], past: [] } },
        'GET /v1/video-visits/AP-1': {
          status: 404,
          body: { code: 'VISIT_NOT_FOUND', message: 'x' },
        },
      },
      { path: '/appointment?id=AP-1' },
    );
    await see(/Video consultations are not available right now/);
    await press('Call this branch');
    expect(Linking.openURL).toHaveBeenCalledWith('tel:+914000000100');
  });
});

describe('the home screen', () => {
  it('shows the next appointment of the active profile', async () => {
    const later = visit({ appointmentId: 'AP-2', startsAt: inHours(90), endsAt: inHours(91) });
    await open({ [LIST]: { body: { upcoming: [visit(), later], past: [] } } });

    await see('Next appointment');
    expect(screen.getAllByRole('button', { name: /Dr\. Arjun Reddy/ })).toHaveLength(1);
    expect(server.to('/v1/appointments')[0]!.profileId).toBe('p');
  });

  it('has quick actions and no empty cards for someone new', async () => {
    await open({ [LIST]: { body: { upcoming: [], past: [] } } });
    await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
    expect(screen.queryByText('Next appointment')).toBeNull();
    for (const name of ['Book a visit', 'Order medicines', 'View records']) {
      expect(isHere(name)).toBe(true);
    }
  });
});
