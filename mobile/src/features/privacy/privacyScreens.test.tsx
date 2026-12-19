import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const PROFILE = {
  id: 'profile-1',
  hisPatientId: 'MRN-100234',
  fullName: 'Asha Rao',
  dateOfBirth: '1988-07-09',
  gender: 'female',
  mobile: '+919876543210',
  email: null,
  address: null,
  bloodGroup: null,
  allergies: [],
  emergencyContact: null,
};
const consent = (type: string, changes: object = {}) => ({
  id: type,
  type,
  textVersion: '1.0',
  grantedAt: '2026-03-12T05:00:00Z',
  withdrawnAt: null,
  personName: null,
  ...changes,
});
const REQUIRED = [consent('TERMS_OF_USE'), consent('PRIVACY_POLICY', { textVersion: '2.4' })];
const READY = {
  id: 'export-1',
  status: 'ready',
  readyBy: '2026-12-21T05:00:00Z',
  expiresAt: '2026-12-25T05:00:00Z',
};
const PREPARING = { ...READY, status: 'preparing', expiresAt: null };

let server: ReturnType<typeof startFakeServer>;

async function open(screenPath: string, routes: Routes = {}) {
  server = startFakeServer({
    'GET /v1/profile': { body: PROFILE },
    'GET /v1/account/consents': { body: REQUIRED },
    'GET /v1/account/export': { body: { export: null } },
    'GET /v1/account/deletion': {
      body: { upcomingAppointments: [], openOrders: [], familyProfiles: [] },
    },
    'GET /v1/branches': { body: [] },
    'PUT /v1/account/consents/promotions': { status: 204 },
    'POST /v1/account/export/export-1/request-code': {
      status: 202,
      body: { expiresInSeconds: 300 },
    },
    ...routes,
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'profile-1' };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'profile-1' });
  useLockStore.setState({ status: 'unlocked', hasOpened: true });
  await renderRouter('./src/app', { initialUrl: screenPath });
}

const press = async (name: string | RegExp, role = 'button') =>
  await fireEvent.press(await screen.findByRole(role as 'button', { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();

beforeEach(() => {
  stored.clear();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  useLockStore.setState(useLockStore.getInitialState(), true);
});

afterEach(() => {
  expect(server.unexpected).toEqual([]);
});

describe('the consents list', () => {
  const tips = (state: string) =>
    screen.findByRole('checkbox', { name: `Health tips and offers, ${state}` });
  const changes = () => server.to('/v1/account/consents/promotions').map(({ body }) => body);

  it('opens from the profile and shows every consent with its version and date', async () => {
    await open('/profile', {
      'GET /v1/account/consents': {
        body: [
          ...REQUIRED,
          consent('GUARDIAN', { personName: 'Anya Rao' }),
          consent('SOMETHING_NEW'),
          // After midnight in India.
          consent('PROMOTIONS', { withdrawnAt: '2026-04-01T20:00:00Z' }),
        ],
      },
    });
    await press('Privacy and consents');
    await see('Terms of use');
    await see('Version 2.4, accepted 12 Mar 2026');
    await see('Guardian consent for Anya Rao');
    await see('Other consent');
    await see('Version 1.0, accepted 12 Mar 2026, withdrawn 2 Apr 2026');
    expect(await tips('Not accepted')).not.toBeChecked();
  });

  it('gives and withdraws the optional consent', async () => {
    const accepted = { body: [...REQUIRED, consent('PROMOTIONS')] };
    await open('/privacy', {
      'GET /v1/account/consents': [{ body: REQUIRED }, accepted, { body: REQUIRED }],
    });
    await fireEvent.press(await tips('Not accepted'));
    const box = await tips('Version 1.0, accepted 12 Mar 2026');
    await waitFor(() => expect(box).toBeChecked());
    await fireEvent.press(box);
    expect(await tips('Not accepted')).not.toBeChecked();
    expect(changes()).toEqual([{ accepted: true }, { accepted: false }]);
  });

  it('shows the saved state again when a change fails', async () => {
    await open('/privacy', { 'PUT /v1/account/consents/promotions': 'offline' });
    await fireEvent.press(await tips('Not accepted'));
    await see(/could not reach the hospital/);
    expect(await tips('Not accepted')).not.toBeChecked();
  });

  it('explains what withdrawing a required consent means, then leads to the deletion', async () => {
    await open('/privacy');
    await press('Withdraw Privacy policy');
    await see(/You cannot use the app without this consent/);
    await press('Keep my consent');
    expect(screen.queryByText(/You cannot use the app/)).toBeNull();

    await press('Withdraw Privacy policy');
    await press('Continue to delete my account');
    await see('What will happen');
    expect(server.calls.filter(({ method }) => method !== 'GET')).toEqual([]);
  });
});

describe('the consent about a family member', () => {
  const child = consent('GUARDIAN', { personName: 'Anya Rao' });
  const path = '/v1/account/consents/GUARDIAN/withdraw';

  it('is withdrawn only after the consequences are confirmed', async () => {
    await open('/privacy', {
      'GET /v1/account/consents': [
        { body: [...REQUIRED, child] },
        { body: [...REQUIRED, { ...child, withdrawnAt: '2026-12-18T05:00:00Z' }] },
      ],
      [`POST ${path}`]: { status: 204 },
    });
    await press('Withdraw consent for Anya Rao');
    await see(/no longer see the records of Anya Rao/);
    expect(server.to(path)).toEqual([]);

    await press('Remove Anya Rao');
    await see(/withdrawn 18 Dec 2026/);
    expect(server.to(path)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Anya Rao/ })).toBeNull();
  });

  it('stays when withdrawing fails', async () => {
    await open('/privacy', {
      'GET /v1/account/consents': { body: [...REQUIRED, child] },
      [`POST ${path}`]: 'offline',
    });
    await press('Withdraw consent for Anya Rao');
    await press('Remove Anya Rao');
    await see(/could not reach the hospital/);
  });
});

describe('downloading the data', () => {
  const openURL = jest.spyOn(Linking, 'openURL');
  const enterCode = async () => {
    await press('Verify with a code and download');
    await see(/sent to \+91 98xxx x3210/);
    await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '123456');
    await press('Download');
  };
  beforeEach(() => openURL.mockReset().mockResolvedValue(undefined));

  it('asks for a copy and says when it is ready', async () => {
    await open('/privacy', {
      'POST /v1/account/export': { status: 202, body: { export: PREPARING } },
    });
    await press('Download my data');
    await see(/within 72 hours/);
    await press('Ask for a copy');
    await see(/will be ready by 21 Dec 2026.*10:30/);
    expect(screen.queryByRole('button', { name: 'Ask for a copy' })).toBeNull();
  });

  it('opens the download only after the code is accepted', async () => {
    await open('/download-data', {
      'GET /v1/account/export': { body: { export: READY } },
      'POST /v1/account/export/export-1/download': [
        { status: 400, body: { code: 'OTP_INCORRECT', attemptsRemaining: 4 } },
        { body: { url: '/v1/mock-files/abc', expiresInSeconds: 600 } },
        { body: { url: 'https://storage.example/file', expiresInSeconds: 600 } },
      ],
    });
    await see(/until 25 Dec 2026.*10:30/);
    await enterCode();
    await see(/4 attempts left/);
    expect(openURL).not.toHaveBeenCalled();

    await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '123456');
    await press('Download');
    await see(/Your browser has opened the download/);
    expect(openURL).toHaveBeenCalledWith(expect.stringMatching(/^http.*\/v1\/mock-files\/abc$/));

    await press('Download again');
    await fireEvent.changeText(await screen.findByLabelText('6-digit code'), '654321');
    await press('Download');
    await waitFor(() => expect(openURL).toHaveBeenCalledWith('https://storage.example/file'));
  });

  it('offers a new copy when the old one is gone', async () => {
    await open('/download-data', {
      'GET /v1/account/export': [{ body: { export: READY } }, { body: { export: null } }],
      'POST /v1/account/export/export-1/download': {
        status: 404,
        body: { code: 'EXPORT_NOT_AVAILABLE' },
      },
    });
    await enterCode();
    expect(await screen.findByRole('button', { name: 'Ask for a copy' })).toBeOnTheScreen();
  });
});
