import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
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
  email: null as string | null,
  address: null,
  bloodGroup: 'B+',
  allergies: ['Penicillin'],
  emergencyContact: null,
};
const NOTHING = { upcomingAppointments: [], openOrders: [], familyProfiles: [] };
const BRANCH = {
  branchId: 'BR-1',
  name: 'Kompally',
  city: 'Kompally',
  address: 'a',
  phone: '1',
  emergencyPhone: '+914000000108',
  mapLocation: null,
  departments: ['Cardiology'],
};

let server: ReturnType<typeof startFakeServer>;

/** Opens the Profile tab of a patient who is signed in and has unlocked the app. */
async function openProfile(routes: Routes = {}) {
  server = startFakeServer({
    'GET /v1/profile': { body: PROFILE },
    'GET /v1/account/deletion': { body: NOTHING },
    'GET /v1/branches': { body: [BRANCH] },
    'POST /v1/account/deletion': { status: 202, body: { erasedAfter: '2027-01-17T00:00:00Z' } },
    'POST /v1/account/mobile/request-code': { status: 202, body: { expiresInSeconds: 300 } },
    'POST /v1/account/mobile': { status: 204 },
    ...routes,
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'profile-1' };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'profile-1' });
  useLockStore.setState({ status: 'unlocked', hasOpened: true });
  await renderRouter('./src/app', { initialUrl: '/profile' });
}

const press = async (name: string | RegExp, role = 'button') =>
  fireEvent.press(await screen.findByRole(role as 'button', { name }));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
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

describe('the profile', () => {
  it('shows the hospital details and what is still missing', async () => {
    await openProfile();
    await see('Asha Rao');
    await see('Hospital ID: MRN-100234');
    await see('9 July 1988 · Female');
    await see('+91 98xxx x3210');
    await see('Penicillin');
    expect(server.to('/v1/profile')[0]?.profileId).toBe('profile-1');
    expect(screen.getAllByText('Not added')).toHaveLength(3);
  });

  it('can be tried again when it does not load, and signing out still works', async () => {
    await openProfile({
      // The app itself tries a second time before it shows an error.
      'GET /v1/profile': ['offline', 'offline', { body: PROFILE }],
      'POST /v1/auth/sign-out': { status: 204 },
    });
    expect(
      await screen.findByText(/could not reach the hospital/, {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
    await press('Try again');
    await see('Asha Rao');
    await press('Sign out');
    expect(await screen.findByLabelText('Mobile number')).toBeOnTheScreen();
  });
});

describe('editing', () => {
  const save = () => press('Save');
  const sent = () => server.calls.filter(({ method }) => method === 'PATCH').map((c) => c.body);

  it('saves an added allergy and shows it on the profile', async () => {
    await openProfile({
      'PATCH /v1/profile': { body: { ...PROFILE, allergies: ['Penicillin', 'Latex'] } },
    });
    await press('Edit my details');
    await type('Add an allergy', 'Latex');
    await press('Add');
    expect(await screen.findByRole('button', { name: 'Remove Latex' })).toBeOnTheScreen();
    await save();
    await see('Penicillin, Latex');
    expect(sent()).toEqual([{ allergies: ['Penicillin', 'Latex'] }]);
  });

  it('sends every changed field and leaves out the rest', async () => {
    await openProfile({ 'PATCH /v1/profile': { body: { ...PROFILE, email: 'a@b.in' } } });
    await press('Edit my details');
    await type('Email', 'a@b.in');
    await press('O+', 'radio');
    await press('Remove Penicillin');
    await type("Contact's name", 'Ravi Rao');
    await type("Contact's mobile number", '98765 00000');
    await type('Relationship to you', 'Husband');
    await save();
    await see('a@b.in');
    expect(sent()).toEqual([
      {
        email: 'a@b.in',
        bloodGroup: 'O+',
        allergies: [],
        emergencyContact: {
          name: 'Ravi Rao',
          mobile: '+919876500000',
          relationship: 'Husband',
        },
      },
    ]);
  });

  it('explains mistakes and sends nothing', async () => {
    await openProfile();
    await press('Edit my details');
    await type("Contact's name", 'Ravi Rao');
    await save();
    expect(await screen.findAllByText(/clear all three contact fields/)).toHaveLength(2);
    await see(/correct the details marked in red/);
    expect(sent()).toEqual([]);
  });

  it('keeps what was typed when saving fails', async () => {
    await openProfile({ 'PATCH /v1/profile': 'offline' });
    await press('Edit my details');
    await type('Email', 'a@b.in');
    await save();
    await see(/could not reach the hospital/);
    expect(screen.getByLabelText('Email').props.value).toBe('a@b.in');
  });
});

describe('changing the mobile number', () => {
  const askForCode = async (mobile = '9123456789') => {
    await press('Change mobile number');
    await type('New mobile number', mobile);
    await press('Send code');
  };

  it('applies the new number after its code is entered', async () => {
    await openProfile({
      'GET /v1/profile': [{ body: PROFILE }, { body: { ...PROFILE, mobile: '+919123456789' } }],
    });
    await askForCode();
    await see(/sent to \+91 91xxx x6789/);
    expect(server.to('/v1/account/mobile')).toEqual([]);
    await type('6-digit code', '123456');
    await press('Change my number');
    await see('+91 91xxx x6789');
    expect(server.to('/v1/account/mobile')[0]?.body).toEqual({
      mobile: '+919123456789',
      code: '123456',
    });
  });

  it('explains a wrong code and a number that is taken, and lets another be used', async () => {
    await openProfile({
      'POST /v1/account/mobile': [
        { status: 400, body: { code: 'OTP_INCORRECT', attemptsRemaining: 3 } },
        { status: 409, body: { code: 'MOBILE_IN_USE' } },
      ],
    });
    await askForCode();
    await type('6-digit code', '111111');
    await press('Change my number');
    await see(/3 attempts left/);
    await type('6-digit code', '123456');
    await press('Change my number');
    await see(/Another account already uses this number/);
    await press('Use a different number');
    expect(await screen.findByLabelText('New mobile number')).toBeOnTheScreen();
  });

  it('refuses the current number', async () => {
    await openProfile({
      'POST /v1/account/mobile/request-code': { status: 400, body: { code: 'SAME_MOBILE' } },
    });
    await askForCode('9876543210');
    await see('This is already your mobile number.');
  });
});

describe('deleting the account', () => {
  const deletions = () =>
    server.calls.filter(({ method, path }) => method === 'POST' && path === '/v1/account/deletion');
  const confirm = async () => {
    await press('I understand that this cannot be undone', 'checkbox');
    await press('Delete my account');
  };

  it('lists what is affected, then signs out once it is confirmed', async () => {
    await openProfile({
      'GET /v1/account/deletion': {
        body: {
          upcomingAppointments: [
            {
              appointmentId: 'A1',
              doctorId: 'D1',
              branchId: 'BR-1',
              mode: 'in-person',
              startsAt: '2026-12-20T05:00:00Z',
            },
          ],
          openOrders: [
            { orderId: 'PH-7', status: 'packed', placedAt: '2026-12-18T20:00:00Z' },
            { orderId: 'PH-6', status: 'out-for-delivery', placedAt: '2026-12-17T08:00:00Z' },
          ],
          familyProfiles: [
            { id: 'p2', fullName: 'Anya Rao' },
            { id: 'p3', fullName: 'Dev Rao' },
          ],
        },
      },
    });
    await press('Delete my account');
    await see('1 upcoming appointment will be cancelled');
    // Both in the hospital's time, 5 hours 30 minutes ahead of UTC.
    await see(/20 Dec 2026.*10:30.*Kompally/);
    await see(/PH-7, placed on 19 Dec 2026/);
    await see('1 open pharmacy order will be cancelled');
    await see('1 pharmacy order is already on its way and will still be delivered');
    await see('2 family members will be unlinked from your account');
    await see('Dev Rao');
    expect(await screen.findByRole('button', { name: 'Delete my account' })).toBeDisabled();
    expect(deletions()).toEqual([]);

    await confirm();
    await see(/Your account is closed/);
    expect(deletions()).toHaveLength(1);
    await waitFor(() => expect(stored.has('session')).toBe(false));
  });

  it('cannot be confirmed before the list has loaded', async () => {
    await openProfile({
      'GET /v1/account/deletion': [
        { status: 503, body: { code: 'HOSPITAL_UNAVAILABLE' } },
        { status: 503, body: { code: 'HOSPITAL_UNAVAILABLE' } },
        { body: NOTHING },
      ],
    });
    await press('Delete my account');
    expect(
      await screen.findByText(/hospital's system is not available/, {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox')).toBeNull();
    await press('Try again');
    await see(/no upcoming appointments, open pharmacy orders or family members/);
  });

  it('keeps the patient signed in when the request fails', async () => {
    await openProfile({ 'POST /v1/account/deletion': 'offline' });
    await press('Delete my account');
    await confirm();
    await see(/could not reach the hospital/);
    expect(useSessionStore.getState().status).toBe('signedIn');
    await act(async () => undefined);
  });
});
