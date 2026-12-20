import { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from '@/testing/fakeBiometrics';
import { stored } from '@/testing/fakeSecureStore';
import { signedInBody, startFakeServer } from '@/testing/fakeServer';
import { useRegistrationStore } from './registration';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const BRANCHES = [
  { branchId: 'BR-1', name: 'Lal Bungalow', city: 'Ameerpet', address: 'a', phone: '1' },
  { branchId: 'BR-2', name: 'Kompally', city: 'Kompally', address: 'b', phone: '2' },
].map((branch) => ({
  ...branch,
  emergencyPhone: '+914000000108',
  mapLocation: null,
  departments: ['Cardiology'],
}));
const NO_ACCOUNT = { status: 404, body: { code: 'ACCOUNT_NOT_FOUND' } };

let server: ReturnType<typeof startFakeServer>;

/** Opens the app on a phone with no session, unless `stored` was given one. */
async function openApp(routes: Routes = {}) {
  server = startFakeServer({
    'POST /v1/auth/otp/request': { status: 202, body: { expiresInSeconds: 300 } },
    'POST /v1/auth/otp/verify': { body: { verificationToken: 'proof', expiresInSeconds: 900 } },
    'POST /v1/auth/sign-in': { body: signedInBody },
    'GET /v1/auth/policies': { body: { terms: '1.0', privacy: '1.0' } },
    'GET /v1/branches': { body: BRANCHES },
    'POST /v1/auth/register': {
      status: 201,
      body: { ...signedInBody, linkedToExistingRecord: false },
    },
    'POST /v1/auth/sign-out': { status: 204 },
    'GET /v1/profile': 'offline',
    ...routes,
  });
  await renderRouter('./src/app');
}

const press = async (name: string | RegExp, role = 'button') =>
  fireEvent.press(await screen.findByRole(role as 'button', { name }));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);

async function enterMobile(mobile = '9876543210') {
  await type('Mobile number', mobile);
  await press('Continue');
}

async function enterCode(code = '123456') {
  await type('6-digit code', code);
  await press('Verify');
}

async function enterDetails({ dateOfBirth = '09071988' } = {}) {
  await type('Full name', 'Asha Rao');
  await type('Date of birth', dateOfBirth);
  await press('Female', 'radio');
}

async function reachConsent(routes: Routes = {}) {
  await openApp({ 'POST /v1/auth/sign-in': NO_ACCOUNT, ...routes });
  await enterMobile();
  await enterCode();
  await enterDetails();
  await press('Continue');
  await screen.findByText('Step 3 of 3: Consent');
}

async function createAccount() {
  await press(/Terms of use/, 'checkbox');
  await press(/Privacy policy/, 'checkbox');
  await press('Create account');
}

const homeIsOpen = async () => expect(await screen.findByText(/^Quick actions$/)).toBeOnTheScreen();

async function choosePin(pin = '2580') {
  await type('Choose a 4-digit PIN', pin);
  await type('Enter the PIN again', pin);
}

/** A session always starts with choosing a PIN. */
async function homeOpensAfterPin() {
  await choosePin();
  await homeIsOpen();
}

beforeEach(() => {
  stored.clear();
  useRegistrationStore.getState().clear();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  useLockStore.setState(useLockStore.getInitialState(), true);
  getEnrolledLevelAsync.mockResolvedValue(SecurityLevel.NONE);
  authenticateAsync.mockReset().mockResolvedValue({ success: true });
});

afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.restoreAllMocks();
});

describe('signing in', () => {
  it('signs a returning patient in and keeps the session on the phone', async () => {
    await openApp();
    await enterMobile('+91 98765 43210');
    expect(await screen.findByText(/sent to \+91 98xxx x3210/)).toBeOnTheScreen();
    await enterCode();
    await homeOpensAfterPin();

    expect(server.to('/v1/auth/otp/verify')[0]?.body).toEqual({
      mobile: '+919876543210',
      purpose: 'sign-in',
      code: '123456',
    });
    expect(server.to('/v1/auth/sign-in')[0]?.body).toMatchObject({
      verificationToken: 'proof',
      device: { deviceId: expect.any(String), deviceModel: expect.any(String) },
    });
    expect(JSON.parse(stored.get('session') ?? '')).toMatchObject({ refreshToken: 'refresh-1' });
    expect(useRegistrationStore.getState().verificationToken).toBeNull();
  });

  it('needs no code when there is a saved session', async () => {
    const { accessToken, refreshToken, accountId } = signedInBody;
    const session = { accessToken, refreshToken, accountId, profileId: 'profile-1' };
    stored.set('session', JSON.stringify(session));
    await openApp();
    await homeOpensAfterPin();
    expect(server.calls).toEqual([]);
  });

  it('asks for no code when the number is not an Indian mobile number', async () => {
    await openApp();
    await enterMobile('1234567890');
    expect(await screen.findByText('Enter a 10-digit Indian mobile number.')).toBeOnTheScreen();
    expect(server.calls).toEqual([]);
  });

  it('shows the attempts left, then blocks further tries', async () => {
    await openApp({
      'POST /v1/auth/otp/verify': [
        { status: 400, body: { code: 'OTP_INCORRECT', attemptsRemaining: 1 } },
        { status: 429, body: { code: 'OTP_LOCKED', retryAfterSeconds: 900 } },
      ],
    });
    await enterMobile();
    await enterCode();
    expect(await screen.findByText(/incorrect. 1 attempt left/)).toBeOnTheScreen();
    await enterCode();
    expect(await screen.findByText(/Try again in 15 minutes/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
  });

  it('says when the next code can be sent, while the last one still works', async () => {
    jest.useFakeTimers();
    try {
      await openApp({
        'POST /v1/auth/otp/request': [
          { body: { expiresInSeconds: 300 } },
          { status: 429, body: { code: 'OTP_LIMIT_REACHED', retryAfterSeconds: 1800 } },
        ],
      });
      await enterMobile();
      await screen.findByLabelText('6-digit code');
      await act(async () => jest.advanceTimersByTime(31_000));
      await press('Resend code');
      expect(await screen.findByText(/new one in 30 minutes/)).toBeOnTheScreen();
      expect(screen.getByRole('button', { name: /30:00|29:59/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Verify' })).toBeEnabled();
      const [first, second] = server.to('/v1/auth/otp/request');
      expect(first!.deviceId).toBeTruthy();
      expect(second!.deviceId).toBe(first!.deviceId);
    } finally {
      jest.useRealTimers();
    }
  });

  it('repeats only the sign-in when the connection drops after the code was accepted', async () => {
    await openApp({ 'POST /v1/auth/sign-in': ['offline', { body: signedInBody }] });
    await enterMobile();
    await enterCode();
    expect(await screen.findByText(/could not reach the hospital/)).toBeOnTheScreen();
    await press('Try again');
    await homeOpensAfterPin();
    expect(server.to('/v1/auth/otp/verify')).toHaveLength(1);
  });

  it('sends a new code after 30 seconds', async () => {
    await openApp();
    await enterMobile();
    const resend = await screen.findByRole('button', { name: /Resend code in 0:/ });
    expect(resend).toBeDisabled();
    const later = Date.now() + 31_000;
    jest.spyOn(Date, 'now').mockImplementation(() => later);
    await waitFor(() => expect(screen.getByText('Resend code')).toBeOnTheScreen(), {
      timeout: 3000,
    });
    await press('Resend code');
    expect(await screen.findByText('We sent you a new code.')).toBeOnTheScreen();
    expect(server.to('/v1/auth/otp/request')).toHaveLength(2);
  });

  it('opens the dialer for an emergency without contacting the server', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await openApp();
    await press('Emergency call');
    expect(openURL).toHaveBeenCalledWith('tel:+919559551955');
    expect(server.calls).toEqual([]);
  });
});

describe('registering', () => {
  it('creates an account with the chosen branch and the accepted versions', async () => {
    await reachConsent();
    await createAccount();
    await homeOpensAfterPin();
    expect(server.to('/v1/auth/register')[0]?.body).toMatchObject({
      verificationToken: 'proof',
      fullName: 'Asha Rao',
      dateOfBirth: '1988-07-09',
      gender: 'female',
      acceptedTermsVersion: '1.0',
      acceptedPrivacyVersion: '1.0',
      acceptsPromotions: false,
    });
    expect(useRegistrationStore.getState().details).toBeNull();
  });

  it('sends the branch the patient picked', async () => {
    await openApp({ 'POST /v1/auth/sign-in': NO_ACCOUNT });
    await enterMobile();
    await enterCode();
    await enterDetails();
    await press(/Kompally/, 'radio');
    await press('Continue');
    await createAccount();
    await homeOpensAfterPin();
    expect(server.to('/v1/auth/register')[0]?.body).toMatchObject({ branchId: 'BR-2' });
  });

  it('does not let someone under 18 continue', async () => {
    await openApp({ 'POST /v1/auth/sign-in': NO_ACCOUNT });
    await enterMobile();
    await enterCode();
    await enterDetails({ dateOfBirth: `0101${new Date().getFullYear() - 10}` });
    await press('Continue');
    expect(await screen.findByText(/You must be 18 or older/)).toBeOnTheScreen();
    expect(screen.getByText(/correct the details marked in red/)).toBeOnTheScreen();
    expect(screen.queryByText(/Step 3 of 3/)).toBeNull();
  });

  it('needs both required boxes, but not the optional one', async () => {
    await reachConsent();
    const isDisabled = () => screen.getByRole('button', { name: 'Create account' });
    await press(/Terms of use/, 'checkbox');
    expect(isDisabled()).toBeDisabled();
    await press(/Privacy policy/, 'checkbox');
    expect(isDisabled()).toBeEnabled();
    await press(/Terms of use/, 'checkbox');
    expect(isDisabled()).toBeDisabled();
  });

  it('asks again when the policies changed in the meantime', async () => {
    await reachConsent({
      'GET /v1/auth/policies': [
        { body: { terms: '1.0', privacy: '1.0' } },
        { body: { terms: '2.0', privacy: '1.0' } },
      ],
      'POST /v1/auth/register': { status: 400, body: { code: 'CONSENT_REQUIRED' } },
    });
    await createAccount();
    expect(
      await screen.findByRole('checkbox', { name: /Terms of use \(version 2.0\)/ }),
    ).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
  });

  it('shows the linked hospital record before the home screen', async () => {
    await reachConsent({
      'POST /v1/auth/register': {
        status: 201,
        body: { ...signedInBody, linkedToExistingRecord: true },
      },
    });
    await createAccount();
    expect(await screen.findByText('Hospital ID: MRN-100234')).toBeOnTheScreen();
    await press('Continue');
    await homeOpensAfterPin();
  });

  it('keeps the details when the number has to be verified again', async () => {
    await reachConsent({
      'POST /v1/auth/register': { status: 401, body: { code: 'VERIFICATION_EXPIRED' } },
    });
    await createAccount();
    await press('Verify my number again');
    await press('Continue');
    await enterCode();
    expect((await screen.findByLabelText('Full name')).props.value).toBe('Asha Rao');
  });

  it('signs in when the number got an account in the meantime', async () => {
    await reachConsent({
      'POST /v1/auth/sign-in': [NO_ACCOUNT, { body: signedInBody }],
      'POST /v1/auth/register': { status: 409, body: { code: 'ACCOUNT_EXISTS' } },
    });
    await createAccount();
    await homeOpensAfterPin();
  });
});

describe('the end of a session', () => {
  const openSignedIn = async (routes: Routes = {}) => {
    await openApp(routes);
    await enterMobile();
    await enterCode();
    await homeOpensAfterPin();
  };

  it.each([{ status: 204 }, 'offline'] as const)('signs out (server: %j)', async (reply) => {
    await openSignedIn({ 'POST /v1/auth/sign-out': reply });
    await press('Profile, tab, 5 of 5');
    await press('Sign out');
    expect(await screen.findByLabelText('Mobile number')).toBeOnTheScreen();
    expect(server.to('/v1/auth/sign-out')[0]?.authorization).toBe('Bearer access-1');
    expect(stored.has('session')).toBe(false);
  });

  it('explains it when the server ended the session', async () => {
    await openSignedIn();
    await act(() => useSessionStore.getState().end('expired'));
    expect(await screen.findByText(/You have been signed out/)).toBeOnTheScreen();
  });
});

describe('the app lock', () => {
  const MINUTES_6 = 6 * 60_000;

  const openWithPin = async (routes: Routes = {}) => {
    await openApp(routes);
    await enterMobile();
    await enterCode();
    await homeOpensAfterPin();
  };
  const beAwayFor = (milliseconds: number) =>
    act(() => {
      useLockStore.getState().leave('background', 0);
      useLockStore.getState().comeBack(milliseconds);
    });

  it('asks for the same PIN twice and refuses an easy one', async () => {
    await openApp();
    await enterMobile();
    await enterCode();
    await type('Choose a 4-digit PIN', '1234');
    expect(await screen.findByText(/too easy to guess/)).toBeOnTheScreen();
    await type('Choose a 4-digit PIN', '2580');
    await type('Enter the PIN again', '2581');
    expect(await screen.findByText(/two PINs were different/)).toBeOnTheScreen();
    expect(stored.has('app-lock')).toBe(false);
    await homeOpensAfterPin();
  });

  it('hides the app until the right PIN is entered', async () => {
    await openWithPin();
    await beAwayFor(MINUTES_6);
    expect(screen.getByText('Welcome back')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Emergency call' })).toBeOnTheScreen();
    expect(screen.queryByText(/^Quick actions$/)).toBeNull();
    await type('4-digit PIN', '9999');
    expect(await screen.findByText(/4 tries left/)).toBeOnTheScreen();
    expect(screen.queryByText(/^Quick actions$/)).toBeNull();
    await type('4-digit PIN', '2580');
    await homeIsOpen();
  });

  it('hides the app while it is in the background', async () => {
    await openWithPin();
    await act(() => useLockStore.getState().leave('background'));
    expect(screen.queryByText(/^Quick actions$/)).toBeNull();
    await act(() => useLockStore.getState().comeBack());
    await homeIsOpen();
  });

  it('unlocks with a fingerprint, and with the PIN when that fails', async () => {
    getEnrolledLevelAsync.mockResolvedValue(SecurityLevel.BIOMETRIC_STRONG);
    await openApp();
    await enterMobile();
    await enterCode();
    await choosePin();
    await press('Use fingerprint or face');
    await homeIsOpen();

    await beAwayFor(MINUTES_6);
    await homeIsOpen();

    authenticateAsync.mockResolvedValue({ success: false });
    await beAwayFor(MINUTES_6);
    expect(screen.queryByText(/^Quick actions$/)).toBeNull();
    await type('4-digit PIN', '2580');
    await homeIsOpen();
    expect(authenticateAsync).toHaveBeenCalledTimes(3);
  });

  it('never opens the home screen on launch before the PIN', async () => {
    await openWithPin();
    await screen.unmount();
    useSessionStore.setState(useSessionStore.getInitialState(), true);
    useLockStore.setState(useLockStore.getInitialState(), true);
    await openApp();
    expect(await screen.findByText('Welcome back')).toBeOnTheScreen();
    expect(screen.queryByText(/^Quick actions$/, { includeHiddenElements: true })).toBeNull();
    await type('4-digit PIN', '2580');
    await homeIsOpen();
  });

  it('lets a patient who forgot the PIN sign out', async () => {
    await openWithPin();
    await beAwayFor(MINUTES_6);
    await press(/Forgot your PIN/);
    expect(await screen.findByLabelText('Mobile number')).toBeOnTheScreen();
    await waitFor(() => expect(stored.has('app-lock')).toBe(false));
    expect(stored.has('session')).toBe(false);
  });
});

it('removes everything that was fetched when the session ends', async () => {
  const clear = jest.spyOn(QueryClient.prototype, 'clear');
  await openApp();
  await enterMobile();
  await enterCode();
  await homeOpensAfterPin();
  expect(clear).not.toHaveBeenCalled();
  await act(() => useSessionStore.getState().end());
  expect(clear).toHaveBeenCalledTimes(1);
});
