import * as Device from 'expo-device';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { useAppConfigStore } from '@/features/app-config/appConfigStore';
import { useLockStore } from '@/features/lock/lockStore';
import { APP_VERSION } from '@/lib/config';
import { useSessionStore } from '@/store/session';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-device', () => ({ modelName: 'Pixel 9' }));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const REPORTS = 'POST /v1/problem-reports';
const BRANCH = {
  branchId: 'BR-AMP',
  name: 'Wellness Hospitals - Ameerpet',
  city: 'Hyderabad',
  address: 'Lal Bungalow',
  phone: '+914000000001',
  emergencyPhone: '+914000000002',
  mapLocation: null,
  departments: [],
};

let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Parameters<typeof startFakeServer>[0] = {}) {
  server = startFakeServer({ 'GET /v1/branches': { body: [BRANCH] }, ...routes });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string | RegExp, role: 'button' | 'radio' = 'button') =>
  fireEvent.press(await screen.findByRole(role, { name }));

beforeEach(() => {
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  useAppConfigStore.setState({ config: null, gate: null });
});
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.restoreAllMocks();
});

describe('help', () => {
  it('answers questions and calls a branch', async () => {
    await open('/help');
    expect(screen.queryByText(/until 2 hours before/)).toBeNull();
    await press('Can I move or cancel an appointment?');
    expect(await screen.findByText(/until 2 hours before/)).toBeOnTheScreen();
    await press(/Ameerpet/);
    expect(Linking.openURL).toHaveBeenCalledWith('tel:+914000000001');
  });

  it('sends a problem with the app version and phone model, and nothing about the patient', async () => {
    await open('/report-problem', {
      [REPORTS]: ['offline', { status: 201, body: { reference: 'K7MP2XQ9' } }],
    });
    expect(await screen.findByRole('button', { name: 'Send' })).toBeDisabled();
    await press('Reports and prescriptions', 'radio');
    await press('Something does not work', 'radio');
    await press('Send');
    expect(await screen.findByText(/could not reach the hospital/)).toBeOnTheScreen();
    await press('Send');
    expect(await screen.findByText('Your reference number is K7MP2XQ9.')).toBeOnTheScreen();

    const [first, second] = server.to('/v1/problem-reports');
    expect(second!.body).toEqual({
      id: (first!.body as { id: string }).id,
      topic: 'records',
      kind: 'does-not-work',
      appVersion: APP_VERSION,
      deviceModel: Device.modelName,
      platform: expect.stringMatching(/^(ANDROID|IOS)$/),
    });
    expect(second!.profileId).toBeUndefined();
  });

  it('shows the grievance officer, or says that there is none yet', async () => {
    await open('/grievance');
    expect(await screen.findByText(/not in the app yet/)).toBeOnTheScreen();
    const grievanceOfficer = {
      name: 'Meera Nair',
      email: 'privacy@hospital.example',
      responseDays: 30,
    };
    useAppConfigStore.setState({ config: { features: {}, grievanceOfficer } as never });
    expect(await screen.findByText('Meera Nair')).toBeOnTheScreen();
    expect(screen.getByText('30 days')).toBeOnTheScreen();
    await press('Write an email');
    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith('mailto:privacy@hospital.example'),
    );
  });
});
