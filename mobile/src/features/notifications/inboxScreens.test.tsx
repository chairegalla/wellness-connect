import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';
import { screenOf } from './screenOf';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const INBOX = 'GET /v1/notifications';
const READ = 'POST /v1/notifications/read';
const PREFERENCES = 'GET /v1/notification-preferences';
const SAVE = 'PATCH /v1/notification-preferences';
const CONSENTS = 'GET /v1/account/consents';
const AGREE = 'PUT /v1/account/consents/promotions';

const id = (number: number) => `00000000-0000-7000-8000-00000000000${number}`;
const ANYA = {
  id: 'anya',
  hisPatientId: 'MRN-2',
  linkedAt: '2026-01-05T04:30:00Z',
  isShared: false,
  adultConsent: null,
  fullName: 'Anya Rao',
  relationship: 'child',
  dateOfBirth: '2019-05-02',
  gender: 'female',
};
const message = (number: number, changes: object = {}) => ({
  id: id(number),
  category: 'appointments',
  title: `Message ${number}`,
  body: 'Dr. Arjun Reddy',
  deepLink: '/appointment?id=AP-1',
  profileId: 'p',
  createdAt: new Date().toISOString(),
  isRead: false,
  ...changes,
});
const page = (notifications: object[], unreadCount: number, nextBefore: string | null = null) => ({
  body: { notifications, unreadCount, nextBefore },
});
const ALL = {
  appointments: true,
  reports: true,
  payments: true,
  'pharmacy-orders': true,
  insurance: true,
  promotions: false,
};

let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Routes) {
  server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'unlocked', hasOpened: true, isCovered: false });
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string | RegExp, role: 'button' | 'checkbox' = 'button') =>
  await fireEvent.press(await screen.findByRole(role, { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const sent = (route: string) =>
  server.calls.filter(({ method, path }) => `${method} ${path}` === route).map((c) => c.body);

beforeEach(() => stored.clear());
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  useSessionStore.setState({ activeMember: null });
});

describe('the inbox', () => {
  it('is in the header with the number of unread messages', async () => {
    await open('/', { [INBOX]: page([message(1)], 3) });
    await press('Notifications, 3 new');
    await see('Message 1');
  });

  it('shows new and older messages, a page at a time', async () => {
    await open('/notifications', {
      [INBOX]: [
        page(
          [message(3), message(2, { createdAt: '2026-01-05T04:30:00Z', isRead: true })],
          1,
          id(2),
        ),
        page([message(1, { createdAt: '2026-01-04T04:30:00Z', isRead: true })], 1),
      ],
    });
    await see('Today');
    await see('Earlier');
    expect(screen.getByRole('button', { name: /^New\. Message 3\./ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Message 2\..*5 Jan 2026/ })).toBeOnTheScreen();
    await press('Show older ones');
    await see('Message 1');
    expect(screen.queryByRole('button', { name: 'Show older ones' })).toBeNull();
  });

  it('switches to the person a message is about and opens its screen', async () => {
    await open('/notifications', {
      [INBOX]: page([message(1, { profileId: 'anya' })], 1),
      [READ]: { body: { unreadCount: 0 } },
      'GET /v1/family': { body: { members: [ANYA], limit: 6, guardianConsentVersion: '1' } },
      'GET /v1/appointments': { body: { upcoming: [], past: [] } },
    });
    await press(/Message 1/);

    await see('You are viewing Anya Rao (child)');
    expect(screen).toHavePathname('/appointment');
    expect(sent(READ)).toEqual([{ id: id(1) }]);
    expect(server.to('/v1/appointments').at(-1)!.profileId).toBe('anya');
  });

  it('goes back to the own profile for a message about the patient', async () => {
    await open('/notifications', {
      [INBOX]: page([message(1, { isRead: true })], 0),
    });
    useSessionStore.getState().setActiveMember({ ...ANYA, relationship: 'child' });
    await press(/Message 1/);
    await waitFor(() => expect(screen).toHavePathname('/appointment'));
    expect(useSessionStore.getState()).toMatchObject({ activeProfileId: 'p', activeMember: null });
  });

  it('stays here when the person is no longer a family member', async () => {
    await open('/notifications', {
      [INBOX]: page([message(1, { profileId: 'anya', isRead: true })], 0),
      'GET /v1/family': { body: { members: [], limit: 6, guardianConsentVersion: '1' } },
    });
    await press(/Message 1/);
    await see('This person is no longer one of your family members.');
    expect(screen).toHavePathname('/notifications');
    expect(useSessionStore.getState().activeProfileId).toBe('p');
  });

  it('marks all as read, but not what arrived after they were shown', async () => {
    await open('/notifications', {
      [INBOX]: page([message(2), message(1)], 2),
      [READ]: { body: { unreadCount: 1 } },
    });
    await press('Mark all as read');
    await waitFor(() => expect(screen.queryByRole('button', { name: /^New\./ })).toBeNull());
    expect(sent(READ)).toEqual([{ upTo: id(2) }]);
  });

  it('says so when there are none, or when they cannot be loaded', async () => {
    await open('/notifications', { [INBOX]: ['offline', 'offline', page([], 0)] });
    await waitFor(() => expect(screen.getByRole('alert')).toBeOnTheScreen(), { timeout: 5_000 });
    await press('Try again');
    await see('You have no notifications.');
  });

  it('opens only screens that this version has', () => {
    expect(screenOf('/appointment?id=AP-1')).toBe('/appointment?id=AP-1');
    expect(screenOf('/something-new')).toBeNull();
    expect(screenOf('https://example.com/family')).toBeNull();
    expect(screenOf(null)).toBeNull();
  });
});

describe('the notification settings', () => {
  const consents = (...types: string[]) => ({
    body: types.map((type, i) => ({
      id: `c${i}`,
      type,
      textVersion: '1',
      grantedAt: '2026-01-05T04:30:00Z',
      withdrawnAt: null,
      personName: null,
    })),
  });

  it('turns one kind of message off', async () => {
    await open('/notification-settings', {
      [PREFERENCES]: { body: ALL },
      [CONSENTS]: consents(),
      [SAVE]: { body: { ...ALL, 'pharmacy-orders': false } },
    });
    await press('Pharmacy orders', 'checkbox');
    await waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Pharmacy orders' })).not.toBeChecked(),
    );
    expect(screen.getByRole('checkbox', { name: 'Reports' })).toBeChecked();
    expect(sent(SAVE)).toEqual([{ 'pharmacy-orders': false }]);
  });

  it('asks for the consent together with the offers', async () => {
    await open('/notification-settings', {
      [PREFERENCES]: { body: ALL },
      [CONSENTS]: [consents(), consents('PROMOTIONS')],
      [AGREE]: { status: 204 },
      [SAVE]: { body: { ...ALL, promotions: true } },
    });
    const name = /^Health tips and offers/;
    await press(name, 'checkbox');
    await waitFor(() => expect(sent(SAVE)).toEqual([{ promotions: true }]));
    await waitFor(() => expect(screen.getByRole('checkbox', { name })).toBeChecked());
    expect(sent(AGREE)).toEqual([{ accepted: true }]);
  });

  it('goes back to what is saved when a change fails', async () => {
    await open('/notification-settings', {
      [PREFERENCES]: { body: ALL },
      [CONSENTS]: consents(),
      [SAVE]: 'offline',
    });
    await press('Reports', 'checkbox');
    await see(/could not reach the hospital/);
    expect(screen.getByRole('checkbox', { name: 'Reports' })).toBeChecked();
  });
});
