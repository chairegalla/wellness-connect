import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { useAppConfigStore } from '@/features/app-config/appConfigStore';
import { useLockStore } from '@/features/lock/lockStore';
import { formatDateTime } from '@/lib/dates';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const HOUR_MS = 60 * 60_000;
const LIST = 'GET /v1/appointments';
const VISIT = 'GET /v1/video-visits/AP-1';
const CONSENT = 'POST /v1/video-visits/AP-1/consent';
const CANCEL = 'POST /v1/appointments/AP-1/cancel';
const IN_PERSON = 'POST /v1/appointments/AP-1/in-person';
const MOVE = 'POST /v1/appointments/AP-1/reschedule';
const NOTICE = /^A video consultation is not for emergencies/;
const tomorrow = new Date(Date.now() + 29.5 * HOUR_MS).toISOString().slice(0, 10);
const at = (time: string) => `${tomorrow}T${time}:00+05:30`;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString();

const BRANCH = {
  branchId: 'BR-AMP',
  name: 'Wellness Hospitals - Ameerpet',
  city: 'Hyderabad',
  address: 'Opposite Lal Bungalow, Ameerpet, Hyderabad',
  phone: '+914000000100',
  emergencyPhone: '+914000000108',
  mapLocation: null,
  departments: ['Cardiology'],
};
const slot = (time: string, mode: string) => ({
  slotId: `SL-${time}`,
  branchId: 'BR-AMP',
  mode,
  startsAt: at(time),
  endsAt: at(time),
});
const DOCTOR = {
  doctorId: 'DR-004',
  name: 'Dr. Arjun Reddy',
  photoUrl: null,
  gender: 'male',
  specialty: 'Cardiology',
  qualifications: ['MBBS'],
  experienceYears: 18,
  languages: ['English'],
  fees: [
    { branchId: 'BR-AMP', mode: 'in-person', amountPaise: 120_000 },
    { branchId: 'BR-AMP', mode: 'video', amountPaise: 96_000 },
  ],
  branches: [BRANCH],
  slots: [slot('09:00', 'in-person'), slot('18:00', 'video')],
};
const appointment = (changes: object = {}) => ({
  appointmentId: 'AP-1',
  status: 'confirmed',
  mode: 'video',
  startsAt: at('18:00'),
  endsAt: at('18:15'),
  doctor: { doctorId: 'DR-004', name: 'Dr. Arjun Reddy', specialty: 'Cardiology' },
  branch: BRANCH,
  refund: null,
  queueNumber: null,
  hospitalChange: null,
  ...changes,
});
const visit = (changes: object = {}) => ({
  appointmentId: 'AP-1',
  state: 'early',
  opensAt: at('17:50'),
  closesAt: at('18:30'),
  consentVersion: '1.0',
  hasConsented: false,
  visitId: null,
  prescriptionId: null,
  ...changes,
});
const list = (upcoming: object[], past: object[] = []) => ({ body: { upcoming, past } });
// It started an hour ago, and only the patient came.
const MISSED = appointment({ startsAt: inHours(-1), endsAt: inHours(-0.75) });
const MISSED_VISIT = { body: visit({ state: 'missed-by-doctor' }) };

let server: ReturnType<typeof startFakeServer>;

async function open(screenPath: string, routes: Routes = {}) {
  server = startFakeServer({
    'GET /v1/doctors/DR-004': { body: DOCTOR },
    [LIST]: list([appointment()]),
    [VISIT]: { body: visit() },
    ...routes,
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'unlocked', hasOpened: true, isCovered: false });
  await renderRouter('./src/app', { initialUrl: screenPath });
}

const press = async (name: string | RegExp, role = 'button') =>
  await fireEvent.press(await screen.findByRole(role as 'button', { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const hasButton = (name: string) => screen.queryByRole('button', { name }) !== null;
const sent = (route: string) =>
  server.calls.filter(({ method, path }) => `${method} ${path}` === route);

beforeEach(() => stored.clear());
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.restoreAllMocks();
  jest.clearAllMocks();
  useSessionStore.setState({ activeMember: null });
});

describe('booking a video consultation', () => {
  it('warns that it is not for emergencies, only for a video time', async () => {
    const call = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined as never);
    await open('/book?doctorId=DR-004');
    await press('9:00 am', 'radio');
    await screen.findByRole('button', { name: 'Confirm booking' });
    expect(screen.queryByText(NOTICE)).toBeNull();

    await press('6:00 pm', 'radio');
    await see(NOTICE);
    await press(/emergency/i);
    expect(call).toHaveBeenCalledWith(expect.stringMatching(/^tel:/));
  });
});

describe('preparing for a video consultation', () => {
  it('records the consent to the text that was shown, after the warning', async () => {
    await open('/appointment?id=AP-1', {
      [CONSENT]: { body: visit({ hasConsented: true }) },
    });
    await press('Prepare for the video consultation');
    await see(NOTICE);
    await see(/is never recorded/);

    await press('I agree to this video consultation');

    await see('You have agreed to this video consultation.');
    await see(`You can join from ${formatDateTime(at('17:50'))}.`);
    await see(NOTICE);
    expect(sent(CONSENT)).toMatchObject([{ profileId: 'p', body: { textVersion: '1.0' } }]);
  });

  it('names the family member the consent is for', async () => {
    await open('/video-visit?id=AP-1');
    await see('Your consent');
    const child = { id: 'c', fullName: 'Anya Rao', relationship: 'child' as const };
    await act(async () =>
      useSessionStore.setState({ activeMember: child as never, activeProfileId: 'c' }),
    );

    await see('You agree for Anya Rao.');
  });

  it('does not take consent to a text it cannot show', async () => {
    await open('/video-visit?id=AP-1', { [VISIT]: { body: visit({ consentVersion: '2.0' }) } });

    await see('Please update the app to read the latest consent text.');
    expect(hasButton('I agree to this video consultation')).toBe(false);
  });

  it('stays without consent when it could not be saved', async () => {
    await open('/video-visit?id=AP-1', {
      [CONSENT]: { status: 409, body: { code: 'VISIT_OVER', message: 'x' } },
      [VISIT]: [{ body: visit() }, { body: visit({ state: 'over' }) }],
    });
    await press('I agree to this video consultation');

    await see('This video consultation is over.');
  });

  it('offers a visit in person to who does not agree', async () => {
    const changed = appointment({ mode: 'in-person', startsAt: at('09:00'), endsAt: at('09:15') });
    await open('/video-visit?id=AP-1', {
      [LIST]: [list([appointment()]), list([changed])],
      [IN_PERSON]: { body: { appointment: changed, feeDuePaise: 120_000 } },
    });
    await press('I do not agree');
    await see('You did not agree');
    await press('Change to a visit in person');

    await press('9:00 am', 'radio');
    expect(screen.queryByRole('radio', { name: '6:00 pm' })).toBeNull();
    await see('₹1,200, to pay at the branch');
    await see('What you paid for the video consultation goes back to you.');
    await press('Move my appointment');

    await see(/^This is now a visit in person\..* Please pay ₹1,200 at the branch\.$/);
    expect(sent(IN_PERSON).map(({ body }) => body)).toEqual([
      { branchId: 'BR-AMP', slotId: 'SL-09:00' },
    ]);
    expect(sent(CONSENT)).toEqual([]);
    expect(hasButton('Prepare for the video consultation')).toBe(false);
  });

  it('leads who does not agree to cancelling', async () => {
    await open('/appointment?id=AP-1');
    await press('Prepare for the video consultation');
    await press('I do not agree');
    await press('Cancel appointment');

    expect(await screen.findByRole('button', { name: 'Change the time' })).toBeOnTheScreen();
  });
});

describe('when the doctor did not join', () => {
  const CHOICES = ['Change the time', 'Change to a visit in person', 'Cancel appointment'];

  it('offers another time, a visit in person or the money back after the end', async () => {
    const refund = { amountPaise: 96_000, status: 'started' };
    const cancelled = { ...MISSED, status: 'cancelled', refund };
    await open('/appointment?id=AP-1', {
      [LIST]: [list([MISSED]), list([], [cancelled])],
      [VISIT]: MISSED_VISIT,
      [CANCEL]: { body: cancelled },
    });
    await see(/^The doctor did not join\./);
    for (const name of CHOICES) expect(hasButton(name)).toBe(true);
    expect(hasButton('Join the video consultation')).toBe(false);

    await press('Cancel appointment');
    await press('Yes, cancel it');

    await see('Cancelled');
    for (const name of CHOICES) expect(hasButton(name)).toBe(false);
  });

  it('forgets it once another time is chosen', async () => {
    await open('/appointment?id=AP-1', {
      [LIST]: [list([MISSED]), list([appointment()])],
      [VISIT]: [MISSED_VISIT, { body: visit() }],
      [MOVE]: { body: appointment() },
    });
    await press('Change the time');
    await press('6:00 pm', 'radio');
    await press('Move my appointment');

    expect(
      await screen.findByRole('button', { name: 'Prepare for the video consultation' }),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/^The doctor did not join\./)).toBeNull();
  });

  it('leads from the video screen to the choices', async () => {
    await open('/video-visit?id=AP-1', { [LIST]: list([MISSED]), [VISIT]: MISSED_VISIT });
    await press('Open the appointment');

    expect(await screen.findByRole('button', { name: CHOICES[1] })).toBeOnTheScreen();
  });
});

describe('an appointment without a video consultation to join', () => {
  it('does not ask about one that is in person', async () => {
    await open('/appointment?id=AP-1', { [LIST]: list([appointment({ mode: 'in-person' })]) });
    await see('Confirmed');
    expect(sent(VISIT)).toEqual([]);
  });

  it('cannot be joined while video is turned off', async () => {
    const { config } = useAppConfigStore.getState();
    await open('/appointment?id=AP-1');
    await screen.findByRole('button', { name: 'Prepare for the video consultation' });
    const features = { ...config?.features, telehealth: false };
    await act(async () => useAppConfigStore.setState({ config: { ...config, features } as never }));
    expect(hasButton('Prepare for the video consultation')).toBe(false);
    await act(async () => useAppConfigStore.setState({ config }));
  });
});
