import type { Dose, Medication } from '@wellness/contracts';
import * as Notifications from 'expo-notifications';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';
import * as Network from 'expo-network';
import type * as Connection from '../../../__mocks__/expo-network';
import type * as Phone from '../../../__mocks__/expo-notifications';
import { useReminderStore } from './reminderStore';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: {
    open: ({ onChange }: { onChange: (event: object, date: Date) => void }) =>
      onChange({ type: 'set' }, new Date(2000, 0, 1, 21, 30)),
  },
}));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const phone = Notifications as unknown as typeof Phone;
const network = Network as unknown as typeof Connection;
const MEDICINES = 'GET /v1/medications';
const DOSES = 'GET /v1/medications/doses';
const SEND = 'POST /v1/medications/doses';
const ADD = 'POST /v1/medications';
const OWN = 'GET /v1/profile';
// Noon in India.
const NOW = Date.parse('2026-12-10T12:00:00+05:30');
const MORNING = '2026-12-10T02:30:00.000Z';
const EVENING = '2026-12-10T14:30:00.000Z';

const medicine = (changes: Partial<Medication> = {}): Medication => ({
  id: 'm-1',
  name: 'Metformin 500 mg',
  dosage: '1 tablet',
  frequency: 'Twice a day',
  doseTimes: ['08:00', '20:00'],
  instructions: null,
  startDate: '2026-12-01',
  endDate: '2026-12-11',
  status: 'active',
  source: 'manual',
  prescriptionId: null,
  unitsPerDose: null,
  unitsRemaining: null,
  allergyConfirmed: false,
  ...changes,
});
const own = {
  body: {
    id: 'p',
    hisPatientId: 'MRN-1',
    fullName: 'Ravi Kumar',
    dateOfBirth: '1980-01-01',
    gender: 'male',
    mobile: '+919876543210',
    email: null,
    address: null,
    bloodGroup: null,
    allergies: [],
    emergencyContact: null,
  },
};
type Routes = Parameters<typeof startFakeServer>[0];
type Sent = { doses: Dose[] };
/** What the backend has been sent. */
let logged: Dose[] = [];
const accept = ({ body }: { body: unknown }) => {
  const { doses } = body as Sent;
  logged.push(...doses);
  return { body: { doses, rejected: [] } };
};

let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Routes) {
  server = startFakeServer({
    [OWN]: own,
    [DOSES]: () => ({ body: logged }),
    [SEND]: accept,
    ...routes,
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string | RegExp, role: 'button' | 'checkbox' | 'radio' = 'button') =>
  await fireEvent.press(await screen.findByRole(role, { name }));
const enter = async (label: string, text: string) =>
  await fireEvent.changeText(await screen.findByLabelText(label), text);
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const has = (text: string | RegExp) => screen.queryByText(text) !== null;
const sentDoses = () =>
  server
    .to('/v1/medications/doses')
    .filter(({ method }) => method === 'POST')
    .flatMap(({ body }) => (body as Sent).doses);
const remindedAt = () =>
  [...phone.scheduled.values()]
    .map(({ trigger }) => new Date((trigger as { date: number }).date).toISOString())
    .sort();

beforeEach(() => {
  jest.useFakeTimers({
    now: NOW,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
  Platform.OS = 'android';
  stored.clear();
  logged = [];
  phone.reset();
  useReminderStore.setState({ queue: [], plans: {}, choices: {}, isLoaded: false });
});
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.useRealTimers();
});

describe('reminders', () => {
  it('are set on the phone with the name, the medicine and the dose, up to the last day', async () => {
    await open('/medicines', { [MEDICINES]: { body: [medicine()] } });
    await waitFor(() =>
      expect(remindedAt()).toEqual([
        EVENING,
        '2026-12-11T02:30:00.000Z',
        '2026-12-11T14:30:00.000Z',
      ]),
    );
    const [first] = phone.scheduled.values();
    expect(first!.content).toMatchObject({
      title: 'Ravi Kumar: Metformin 500 mg',
      body: '1 tablet',
      categoryIdentifier: 'dose',
    });
  });

  it('are answered without a network, and the answer is sent later', async () => {
    await open('/medicines', { [MEDICINES]: { body: [medicine()] }, [SEND]: ['offline', accept] });
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    const { data } = [...phone.scheduled.values()][0]!.content;
    await act(async () => phone.answer(data, 'taken'));
    const evening = { name: 'Taken: Metformin 500 mg, 8:00 pm' };
    await waitFor(() => expect(screen.queryByRole('button', evening)).toBeNull());
    expect(stored.get('medicine-reminders')).toContain('"status":"taken"');
    await waitFor(() => expect(sentDoses()).toHaveLength(1));

    await act(async () => useLockStore.getState().leave('background'));
    await act(async () => useLockStore.getState().comeBack());
    await waitFor(() => expect(sentDoses()).toHaveLength(2));
    expect(sentDoses()[1]).toMatchObject({
      medicationId: 'm-1',
      scheduledAt: EVENING,
      status: 'taken',
    });
    await waitFor(() => expect(useReminderStore.getState().queue).toEqual([]));
    // It was taken early, so the phone does not remind of it any more.
    expect(remindedAt()).not.toContain(EVENING);
  });

  it('send the answers that wait as soon as the connection is back', async () => {
    await open('/medicines', { [MEDICINES]: { body: [medicine()] }, [SEND]: ['offline', accept] });
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    await act(async () => network.setConnected(false));
    await press('Taken: Metformin 500 mg, 8:00 am');
    await waitFor(() => expect(sentDoses()).toHaveLength(1));
    expect(useReminderStore.getState().queue).toHaveLength(1);
    await act(async () => network.setConnected(true));
    await waitFor(() => expect(useReminderStore.getState().queue).toHaveLength(0));
    expect(logged).toMatchObject([{ scheduledAt: MORNING, status: 'taken' }]);
  });

  it('are answered while the app is locked, which shows and loads nothing', async () => {
    await open('/', { [MEDICINES]: { body: [medicine()] } });
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    const { data } = [...phone.scheduled.values()][0]!.content;
    await act(async () => useLockStore.setState({ status: 'locked' }));
    const before = server.calls.length;
    await act(async () => phone.answer(data, 'skip'));
    await waitFor(() =>
      expect(useReminderStore.getState().queue).toMatchObject([{ status: 'skipped' }]),
    );
    expect(server.calls).toHaveLength(before);

    await act(async () => useLockStore.getState().unlock());
    await waitFor(() => expect(screen).toHavePathname('/medicines'));
    await waitFor(() => expect(sentDoses()).toMatchObject([{ status: 'skipped' }]));
  });

  it('count as missed when nobody answers them', async () => {
    const plan = {
      profileId: 'p',
      doseTimes: ['08:00', '20:00'],
      startDate: '2026-12-01',
      endDate: '2026-12-11',
      settledUntil: Date.parse('2026-12-09T12:00:00+05:30'),
      refillAt: null,
    };
    const saved = { queue: [], plans: { 'm-1': plan }, choices: {} };
    stored.set('medicine-reminders', JSON.stringify(saved));
    await open('/', { [MEDICINES]: { body: [medicine()] } });
    await waitFor(() =>
      expect(sentDoses()).toMatchObject([
        { scheduledAt: '2026-12-09T14:30:00.000Z', status: 'missed' },
      ]),
    );
  });

  it('can be switched off for one medicine', async () => {
    await open('/medicine?id=m-1', { [MEDICINES]: { body: [medicine()] } });
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    await press('Remind me on this phone', 'checkbox');
    await waitFor(() => expect(phone.scheduled.size).toBe(0));
  });

  it('are not set for a family member unless that is asked for', async () => {
    const child = {
      id: 'child',
      fullName: 'Asha Kumar',
      relationship: 'child',
      dateOfBirth: '2018-01-01',
      gender: 'female',
      hisPatientId: 'MRN-2',
      linkedAt: MORNING,
      isShared: false,
      adultConsent: null,
    };
    await open('/', {
      'GET /v1/family': { body: { members: [child], limit: 6, guardianConsentVersion: '1' } },
      [MEDICINES]: ({ profileId }) => ({ body: profileId === 'child' ? [medicine()] : [] }),
    });
    await act(async () => useSessionStore.getState().setActiveMember(child as never));
    await press('My medicines');
    await press(/^Metformin 500 mg\. 1 tablet/);
    expect(phone.scheduled.size).toBe(0);
    await press('Remind me on this phone', 'checkbox');
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    expect([...phone.scheduled.values()][0]!.content.title).toBe('Asha Kumar: Metformin 500 mg');
  });

  it('say so when the phone does not allow them', async () => {
    phone.permission.granted = false;
    await open('/medicines', { [MEDICINES]: { body: [medicine()] } });
    await see('Your phone does not let this app show reminders.');
    await press('Allow reminders');
    await waitFor(() => expect(has(/does not let this app/)).toBe(false));
  });

  it('are set again for the exact time once the phone allows that', async () => {
    phone.exactTimes.granted = false;
    await open('/medicines', { [MEDICINES]: { body: [medicine()] } });
    await see('Your phone may show reminders up to an hour late.');
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    const areExact = () =>
      [...phone.scheduled.values()].map(({ content }) => content.data?.isExact);
    expect(areExact()).toEqual([false, false, false]);
    await press('Allow reminders on time');
    await waitFor(() => expect(areExact()).toEqual([true, true, true]));
    expect(has(/up to an hour late/)).toBe(false);
  });

  it('keep their buttons when the phone refuses the channel', async () => {
    phone.setNotificationCategoryAsync.mockClear();
    phone.setNotificationChannelAsync.mockRejectedValueOnce(new Error('refused'));
    await open('/medicines', { [MEDICINES]: { body: [medicine()] } });
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    expect(phone.setNotificationCategoryAsync).toHaveBeenCalledWith('dose', [
      { identifier: 'taken', buttonTitle: 'Taken' },
      { identifier: 'skip', buttonTitle: 'Skip' },
    ]);
  });

  it('leave the phone when the patient signs out', async () => {
    await open('/', { [MEDICINES]: { body: [medicine()] } });
    await waitFor(() => expect(phone.scheduled.size).toBe(3));
    await act(async () => useSessionStore.getState().end());
    await waitFor(() => expect(phone.scheduled.size).toBe(0));
    await waitFor(() => expect(stored.has('medicine-reminders')).toBe(false));
  });
});

describe("today's medicines", () => {
  it('are on the home screen, and are answered there', async () => {
    const dose = { medicationId: 'm-1', scheduledAt: MORNING, recordedAt: MORNING };
    logged = [{ ...dose, status: 'missed' }];
    await open('/', { [MEDICINES]: { body: [medicine()] } });
    await see("Today's medicines");
    await see('Missed');
    await press('Skip: Metformin 500 mg, 8:00 pm');
    await see('Skipped');
    await press('Taken: Metformin 500 mg, 8:00 am');
    await waitFor(() => expect(has('Missed')).toBe(false));
    await waitFor(() => expect(sentDoses()).toHaveLength(2));
  });

  it('take no space when there are none', async () => {
    await open('/', {});
    await see('Quick actions');
    expect(has("Today's medicines")).toBe(false);
  });
});

describe('a low supply', () => {
  const low = medicine({ endDate: null, unitsPerDose: 1, unitsRemaining: 6 });

  it('is announced once, and leads to the pharmacy', async () => {
    await open('/medicines', { [MEDICINES]: { body: [low] } });
    await waitFor(() => expect(phone.shown).toHaveLength(1));
    expect(phone.shown[0]!.content).toMatchObject({
      title: 'Ravi Kumar: medicine running low',
      body: 'Metformin 500 mg lasts for 3 days or less.',
      categoryIdentifier: 'refill',
    });
    await see('Metformin 500 mg: 3 days left.');
    await act(async () => useLockStore.getState().leave('background'));
    await act(async () => useLockStore.getState().comeBack());
    await waitFor(() => expect(server.to('/v1/medications').length).toBeGreaterThan(1));
    expect(phone.shown).toHaveLength(1);

    await act(async () => phone.answer(phone.shown[0]!.content.data, 'order'));
    await waitFor(() => expect(screen).toHavePathname('/pharmacy'));
  });

  it('is planned ahead for the day it will happen', async () => {
    await open('/medicines', { [MEDICINES]: { body: [{ ...low, unitsRemaining: 20 }] } });
    await waitFor(() => expect(phone.scheduled.size).toBeGreaterThan(3));
    const refills = [...phone.scheduled.values()].filter(
      ({ content }) => content.categoryIdentifier === 'refill',
    );
    expect(refills).toHaveLength(1);
    expect(phone.shown).toEqual([]);
    expect(has(/days left/)).toBe(false);
  });
});

describe('a medicine', () => {
  it('is added with its times, and warns of an allergy first', async () => {
    const matches = [{ name: 'Amoxicillin', allergies: ['Penicillin'] }];
    const refusal = { code: 'ALLERGY_MATCH', message: '', matches };
    await open('/edit-medicine', {
      [ADD]: [
        { status: 409, body: refusal },
        ({ body }) => ({ status: 201, body: medicine(body as object) }),
      ],
    });
    await press('Save');
    await see('Enter the name of the medicine.');
    await see('Enter the dose, such as 1 tablet.');
    await enter('Medicine name', 'Amoxicillin');
    await enter('Dose', '1 tablet');
    await press('Twice a day', 'radio');
    await press('Add a time');
    await enter('Last day (optional)', '09122026');
    await enter('How many you have now', '10');
    await press('Save');
    await see('The last day cannot be before the first day.');
    await see('Enter how many you take each time.');
    expect(server.to('/v1/medications').filter(({ method }) => method === 'POST')).toEqual([]);
    await enter('Last day (optional)', '20122026');
    await enter('How many each time', '0,5');
    await press('Save');
    await see(/Amoxicillin may contain something you are allergic to: Penicillin/);
    await press('Add it anyway');

    const posts = () => server.to('/v1/medications').filter(({ method }) => method === 'POST');
    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(posts()[1]!.body).toEqual({
      id: (posts()[0]!.body as { id: string }).id,
      name: 'Amoxicillin',
      dosage: '1 tablet',
      frequency: '3 times a day',
      doseTimes: ['08:00', '20:00', '21:30'],
      instructions: null,
      startDate: '2026-12-10',
      endDate: '2026-12-20',
      unitsPerDose: 0.5,
      unitsRemaining: 10,
      confirmAllergyMatch: true,
    });
  });

  it('is changed by sending only what is different', async () => {
    const entry = medicine({ frequency: 'After food', unitsPerDose: 1, unitsRemaining: 30 });
    await open('/medicine?id=m-1', {
      [MEDICINES]: { body: [entry] },
      'PATCH /v1/medications/m-1': { body: { ...entry, dosage: '2 tablets' } },
    });
    await press('Change');
    await enter('Dose', '2 tablets');
    await press('Save');
    await waitFor(() =>
      expect(server.to('/v1/medications/m-1')[0]!.body).toEqual({
        dosage: '2 tablets',
        confirmAllergyMatch: false,
      }),
    );
  });

  it('shows how well it was taken, and leaves the list after asking', async () => {
    const dose = { medicationId: 'm-1', recordedAt: MORNING };
    await open('/medicines', {
      [MEDICINES]: [{ body: [medicine()] }],
      [DOSES]: {
        body: [
          { ...dose, scheduledAt: MORNING, status: 'taken' },
          { ...dose, scheduledAt: '2026-12-09T14:30:00.000Z', status: 'skipped' },
        ],
      },
      'DELETE /v1/medications/m-1': { status: 204 },
    });
    await press(/^Metformin 500 mg\. 1 tablet/);
    await see('50% taken: 1 of 2 doses');
    await press('Stop this medicine');
    await press('Yes, take it off the list');
    await waitFor(() => expect(screen).toHavePathname('/medicines'));
  });
});
