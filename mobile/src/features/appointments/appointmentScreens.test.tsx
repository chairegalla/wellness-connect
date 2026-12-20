import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import type { AppConfig } from '@wellness/contracts';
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
const ALL_ON = {
  telehealth: true,
  records: true,
  pharmacy: true,
  medications: true,
  insurance: true,
};
const LIST = 'GET /v1/appointments';
const BOOK = 'POST /v1/appointments';
const CANCEL = 'POST /v1/appointments/AP-1/cancel';
const MOVE = 'POST /v1/appointments/AP-1/reschedule';
const tomorrow = new Date(Date.now() + 29.5 * HOUR_MS).toISOString().slice(0, 10);
const at = (time: string) => `${tomorrow}T${time}:00+05:30`;

const AMEERPET = {
  branchId: 'BR-AMP',
  name: 'Wellness Hospitals - Ameerpet',
  city: 'Hyderabad',
  address: 'Opposite Lal Bungalow, Ameerpet, Hyderabad',
  phone: '+914000000100',
  emergencyPhone: '+914000000108',
  mapLocation: null,
  departments: ['Cardiology'],
};
const slot = (time: string, mode = 'in-person') => ({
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
  branches: [AMEERPET],
  slots: [slot('09:00'), slot('09:15'), slot('18:00', 'video')],
};
const appointment = (changes: object = {}) => ({
  appointmentId: 'AP-1',
  status: 'confirmed',
  mode: 'in-person',
  startsAt: at('09:00'),
  endsAt: at('09:15'),
  doctor: { doctorId: 'DR-004', name: 'Dr. Arjun Reddy', specialty: 'Cardiology' },
  branch: AMEERPET,
  refund: null,
  queueNumber: null,
  hospitalChange: null,
  ...changes,
});
const startingIn = (hours: number) => {
  const start = Date.now() + hours * HOUR_MS;
  return {
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + HOUR_MS / 4).toISOString(),
  };
};
const list = (upcoming: object[], past: object[] = []) => ({ body: { upcoming, past } });
const refused = (code: string, more: object = {}) => ({
  status: 409,
  body: { code, message: 'x', ...more },
});

let server: ReturnType<typeof startFakeServer>;

async function open(screenPath: string, routes: Routes = {}) {
  server = startFakeServer({
    'GET /v1/doctors/DR-004': { body: DOCTOR },
    [LIST]: list([appointment()]),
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
const gone = (text: string | RegExp) => expect(screen.queryByText(text)).toBeNull();
const sent = (route: string) =>
  server.calls.filter(({ method, path }) => `${method} ${path}` === route);

beforeEach(() => stored.clear());
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.restoreAllMocks();
  jest.clearAllMocks();
  useSessionStore.setState({ activeMember: null });
});

describe('the appointments tab', () => {
  it('lists upcoming and past appointments with their status', async () => {
    await open('/appointments', {
      [LIST]: list(
        [appointment(), appointment({ appointmentId: 'AP-2', status: 'checked-in' })],
        [
          appointment({ appointmentId: 'AP-3', status: 'no-show', startsAt: at('08:00') }),
          appointment({ appointmentId: 'AP-4', doctor: null, branch: null, mode: 'video' }),
        ],
      ),
    });

    await see('Upcoming');
    const details = 'Dr. Arjun Reddy. Cardiology. In-person · Ameerpet';
    const names = [
      `Tomorrow, 9:00 am. ${details}. Confirmed`,
      `Tomorrow, 9:00 am. ${details}. Checked in`,
      `${formatDateTime(at('08:00'))}. ${details}. Missed`,
      // The hospital never closed it, so there is no status to show.
      `${formatDateTime(at('09:00'))}. Doctor no longer listed. Video`,
    ];
    for (const name of names) expect(screen.getByRole('button', { name })).toBeOnTheScreen();
    expect(sent(LIST)[0]!.profileId).toBe('p');
  });

  it('says when there are none', async () => {
    await open('/appointments', { [LIST]: list([]) });

    await see('You have no upcoming appointments.');
    gone('Past');
  });

  it('still leads to the doctors when the list cannot be loaded', async () => {
    await open('/appointments', { [LIST]: 'offline' });

    expect(
      await screen.findByText(/^We could not reach the hospital/, {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Find a doctor' })).toBeEnabled();
  });
});

describe('booking', () => {
  const booked = {
    status: 201,
    body: { status: 'booked', appointment: appointment(), feeDuePaise: 120_000 },
  };

  it('goes from the doctor to a confirmed appointment, with the fee shown first', async () => {
    await open('/doctor?id=DR-004', {
      [LIST]: [list([]), list([appointment()])],
      [BOOK]: booked,
    });
    await press('Book appointment');
    expect(screen.queryByRole('button', { name: 'Confirm booking' })).toBeNull();

    await press('9:00 am', 'radio');
    await see('₹1,200, to pay at the branch');
    await see('You');
    await press('Confirm booking');

    await see('Your appointment is booked. Please pay ₹1,200 at the branch.');
    await see('AP-1');
    await see('Dr. Arjun Reddy');
    await see(formatDateTime(at('09:00')));
    const [call, ...more] = sent(BOOK);
    expect(more).toEqual([]);
    expect(call).toMatchObject({
      profileId: 'p',
      body: { doctorId: 'DR-004', branchId: 'BR-AMP', mode: 'in-person', slotId: 'SL-09:00' },
    });
  });

  it('names the family member it is for', async () => {
    await open('/book?doctorId=DR-004');
    await waitFor(() => expect(screen.getByText('Dr. Arjun Reddy')).toBeOnTheScreen());
    const child = { id: 'c', fullName: 'Anya Rao', relationship: 'child' as const };
    await act(async () => useSessionStore.setState({ activeMember: child, activeProfileId: 'c' }));

    await press('9:15 am', 'radio');

    await see('Anya Rao');
    await see(/^You are viewing/);
  });

  it('offers the next free times when someone else was faster', async () => {
    const nextSlots = [slot('09:15'), slot('11:30')];
    await open('/book?doctorId=DR-004', {
      [BOOK]: [refused('SLOT_TAKEN', { nextSlots }), booked],
    });
    await press('9:00 am', 'radio');
    await press('Confirm booking');

    await see('Someone else just booked that time. These are the next free ones.');
    expect(screen.queryByRole('button', { name: 'Confirm booking' })).toBeNull();
    await press('Tomorrow, 11:30 am', 'radio');
    await press('Confirm booking');

    await see(/^Your appointment is booked/);
    expect(sent(BOOK).map(({ body }) => (body as { slotId: string }).slotId)).toEqual([
      'SL-09:00',
      'SL-11:30',
    ]);
  });

  it('keeps the chosen time after a lost connection, so that it can be tried again', async () => {
    await open('/book?doctorId=DR-004', { [BOOK]: ['offline', booked] });
    await press('9:00 am', 'radio');
    await press('Confirm booking');
    await see(/^We could not reach the hospital/);

    await press('Confirm booking');

    await see(/^Your appointment is booked/);
  });

  it('does not hold a video slot while payments are turned off', async () => {
    const features = { ...ALL_ON, payments: false };
    useAppConfigStore.setState({ config: { features } as AppConfig });
    await open('/book?doctorId=DR-004');
    await press('6:00 pm', 'radio');

    await see('₹960');
    await see(/^A video consultation has to be paid for in the app/);
    expect(screen.getByRole('button', { name: 'Continue to payment' })).toBeDisabled();
    useAppConfigStore.setState({ config: null });
  });

  it('cannot be started without a free time', async () => {
    await open('/doctor?id=DR-004', {
      'GET /v1/doctors/DR-004': { body: { ...DOCTOR, slots: [] } },
    });
    expect(await screen.findByRole('button', { name: 'Book appointment' })).toBeDisabled();
  });
});

describe('moving an appointment', () => {
  it('offers times of the same type, and shows the new one', async () => {
    const moved = appointment({ startsAt: at('09:15') });
    await open('/appointments', {
      [LIST]: [list([appointment()]), list([moved])],
      [MOVE]: { body: moved },
    });
    await press(/^Tomorrow, 9:00 am/);
    await press('Change the time');

    await see('Current time');
    expect(screen.queryByRole('radio', { name: '6:00 pm' })).toBeNull();
    await press('9:15 am', 'radio');
    await press('Move my appointment');

    await see('Your appointment has been moved.');
    await see(formatDateTime(at('09:15')));
    expect(sent(MOVE).map(({ body }) => body)).toEqual([
      { branchId: 'BR-AMP', slotId: 'SL-09:15' },
    ]);
  });

  it('explains why a paid one cannot go to a branch with another fee', async () => {
    await open('/book?doctorId=DR-004&appointmentId=AP-1', { [MOVE]: refused('FEE_DIFFERS') });
    await press('9:15 am', 'radio');
    await press('Move my appointment');

    await see(/^You have already paid, and the fee at this branch is different/);
  });

  it('says when the appointment is no longer there', async () => {
    await open('/book?doctorId=DR-004&appointmentId=AP-9');
    await see(/^We could not find this appointment/);
  });
});

describe('cancelling an appointment', () => {
  it('asks first, and then shows the refund', async () => {
    const refund = { amountPaise: 96_000, status: 'started' };
    const cancelled = appointment({ status: 'cancelled', refund });
    await open('/appointment?id=AP-1', {
      [LIST]: [list([appointment()]), list([], [cancelled])],
      [CANCEL]: { body: cancelled },
    });
    await press('Cancel appointment');
    await see(/Anything you paid online is refunded in full/);
    await press('Keep it');
    expect(sent(CANCEL)).toEqual([]);

    await press('Cancel appointment');
    await press('Yes, cancel it');

    await see('Cancelled');
    await see('₹960 on its way to your original payment method');
    expect(screen.queryByRole('button', { name: 'Cancel appointment' })).toBeNull();
    expect(sent(CANCEL)[0]!.profileId).toBe('p');
  });

  it('gives the branch number instead when less than 2 hours are left', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await open('/appointment?id=AP-1', { [LIST]: list([appointment(startingIn(1.9))]) });

    await see(/^Less than 2 hours are left/);
    expect(screen.queryByRole('button', { name: 'Change the time' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel appointment' })).toBeNull();
    await press('Call this branch');
    expect(openURL).toHaveBeenCalledWith('tel:+914000000100');
  });

  it('believes the hospital when it says that it is too late', async () => {
    await open('/appointment?id=AP-1', { [CANCEL]: refused('TOO_LATE_TO_CHANGE') });
    await press('Cancel appointment');
    await press('Yes, cancel it');

    await see(/^Less than 2 hours are left/);
    expect(screen.getByRole('button', { name: 'Call this branch' })).toBeOnTheScreen();
  });
});

describe('booking limits', () => {
  const held = { limit: 5, heldSlots: 0 };

  it('shows the appointments when there are too many', async () => {
    const appointments = [1, 2, 3, 4, 5].map((day) =>
      appointment({ appointmentId: `AP-${day}`, ...startingIn(day * 24) }),
    );
    await open('/book?doctorId=DR-004', {
      [BOOK]: refused('BOOKING_LIMIT_REACHED', { ...held, appointments }),
    });
    await press('9:00 am', 'radio');
    await press('Confirm booking');

    await see(/^You can have 5 upcoming appointments at a time/);
    expect(screen.getAllByRole('button', { name: /Dr. Arjun Reddy. Cardiology/ })).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /^Change the time/ })).toBeNull();

    await press('Choose another time');
    expect(await screen.findByRole('radio', { name: '9:15 am' })).toBeOnTheScreen();
  });

  it('offers to move the one with the same doctor on that day', async () => {
    const mine = appointment();
    await open('/book?doctorId=DR-004', {
      [BOOK]: refused('DOCTOR_DAY_LIMIT_REACHED', { ...held, limit: 1, appointments: [mine] }),
    });
    await press('9:15 am', 'radio');
    await press('Confirm booking');

    await see('You can have 1 appointment with the same doctor on one day.');
    await press('Change the time of that appointment');

    await see('Current time');
    await see(formatDateTime(mine.startsAt));
  });

  it('explains a time that is still waiting for a payment', async () => {
    const body = { limit: 1, heldSlots: 1, appointments: [] };
    await open('/book?doctorId=DR-004', { [BOOK]: refused('DOCTOR_DAY_LIMIT_REACHED', body) });
    await press('9:15 am', 'radio');
    await press('Confirm booking');
    await see(/^A time that is still waiting for your payment counts too/);
  });

  it('applies to a move, without offering to move yet another one', async () => {
    const other = appointment({ appointmentId: 'AP-2' });
    await open('/book?doctorId=DR-004&appointmentId=AP-1', {
      [MOVE]: refused('DOCTOR_DAY_LIMIT_REACHED', { ...held, limit: 1, appointments: [other] }),
    });
    await press('9:15 am', 'radio');
    await press('Move my appointment');

    await see('You can have 1 appointment with the same doctor on one day.');
    expect(screen.queryByRole('button', { name: /^Change the time/ })).toBeNull();
  });
});

describe('changes made by the hospital', () => {
  const ACCEPT = 'POST /v1/appointments/AP-1/accept';
  const OTHERS = 'GET /v1/appointments/AP-1/alternatives';
  const change = (kind: string) => ({ hospitalChange: { kind, reason: 'doctor-unavailable' } });

  it('lets the patient accept a new time', async () => {
    const moved = appointment(change('moved'));
    await open('/appointments', {
      [LIST]: [list([moved]), list([appointment()])],
      [ACCEPT]: { body: appointment() },
    });
    await press(/New time: please accept or cancel$/);
    await see(/^The doctor is not available at your original time/);

    await press('Accept the new time');

    await see('Confirmed');
    expect(screen.queryByRole('button', { name: 'Accept the new time' })).toBeNull();
    expect(sent(ACCEPT).map(({ body }) => body)).toEqual([{ startsAt: at('09:00') }]);
  });

  it('lets the patient cancel a moved one when less than 2 hours are left', async () => {
    const soon = { ...startingIn(1), ...change('moved') };
    const cancelled = appointment({ ...soon, status: 'cancelled', hospitalChange: null });
    await open('/appointment?id=AP-1', {
      [LIST]: [list([appointment(soon)]), list([], [cancelled])],
      [CANCEL]: { body: cancelled },
    });
    await press('Cancel appointment');
    expect(screen.queryByRole('button', { name: 'Change the time' })).toBeNull();
    await press('Yes, cancel it');
    await see('Cancelled');
  });

  it('shows the latest time when the hospital moved it again', async () => {
    const again = appointment({ ...change('moved'), startsAt: at('18:00') });
    await open('/appointment?id=AP-1', {
      [LIST]: [list([appointment(change('moved'))]), list([again])],
      [ACCEPT]: refused('APPOINTMENT_CHANGED'),
    });
    await press('Accept the new time');

    await see(/^The hospital has changed this appointment again/);
    await see(formatDateTime(at('18:00')));
  });

  it('suggests other times for a cancelled one, and opens the chosen one', async () => {
    const cancelled = appointment({ status: 'cancelled', ...change('cancelled') });
    const other = { doctorId: 'DR-005', name: 'Dr. Meera Nair', specialty: 'Cardiology' };
    await open('/appointment?id=AP-1', {
      [LIST]: list([], [cancelled]),
      [OTHERS]: {
        body: {
          sameDoctor: [slot('09:15')],
          otherDoctors: [{ doctor: other, nextSlot: { ...slot('11:30'), slotId: 'SL-X' } }],
        },
      },
    });
    await see('Cancelled by the hospital');
    expect(
      await screen.findByRole('button', { name: 'Tomorrow, 11:30 am · Dr. Meera Nair' }),
    ).toBeOnTheScreen();

    await press('Tomorrow, 9:15 am · Dr. Arjun Reddy');

    expect(await screen.findByRole('button', { name: 'Confirm booking' })).toBeEnabled();
    expect(screen.getByRole('radio', { name: '9:15 am' })).toBeChecked();
  });
});

describe('one appointment', () => {
  it('shows the queue number after the check-in', async () => {
    const waiting = appointment({ status: 'checked-in', queueNumber: 12 });
    await open('/appointments', { [LIST]: list([waiting]) });
    await press(/Checked in · number 12 in the queue$/);
    await see('Booking ID');
    expect(screen.getAllByText('Checked in · number 12 in the queue').length).toBeGreaterThan(0);
  });

  it('offers to book again after a missed one', async () => {
    await open('/appointment?id=AP-1', {
      [LIST]: list([], [appointment({ status: 'no-show', ...startingIn(-5) })]),
    });
    await see('Missed');
    await press('Book again');
    expect(await screen.findByRole('radio', { name: '9:00 am' })).toBeOnTheScreen();
  });

  it.each(['checked-in', 'completed', 'cancelled', 'no-show'])(
    'cannot be changed when it is %s',
    async (status) => {
      await open('/appointment?id=AP-1', { [LIST]: list([], [appointment({ status })]) });
      await see('Booking ID');
      expect(screen.queryByRole('button', { name: 'Change the time' })).toBeNull();
    },
  );

  it('does not claim to be confirmed once it is over', async () => {
    await open('/appointment?id=AP-1', { [LIST]: list([], [appointment(startingIn(-5))]) });
    await see('Booking ID');
    gone('Confirmed');
    gone(/^Less than 2 hours/);
  });

  it('says when it is not there', async () => {
    await open('/appointment?id=AP-9');
    await see(/^We could not find this appointment/);
  });
});
