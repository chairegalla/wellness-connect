import type { Medication } from '@wellness/contracts';
import * as Localization from 'expo-localization';
import * as Notifications from 'expo-notifications';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';
import type * as Phone from '../../__mocks__/expo-notifications';
import i18n from './index';
import { deviceLanguage, useLanguageStore } from './language';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-localization', () => {
  const english = [{ languageCode: 'en' }];
  return { getLocales: () => english, useLocales: jest.fn(() => english) };
});

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const phone = Notifications as unknown as typeof Phone;
const TELUGU = [{ languageCode: 'te' }];
const ENGLISH = [{ languageCode: 'en' }];
/** Leaves most texts out, so that those show in English. */
const TEXTS = {
  language: { name: 'తెలుగు', device: 'ఫోన్ భాష' },
  profile: { family: 'కుటుంబ సభ్యులు' },
  medicines: { renewTitle: 'యాప్ తెరవండి' },
};
const medicine: Medication = {
  id: 'm-1',
  name: 'Metformin 500 mg',
  dosage: '1 tablet',
  frequency: 'Four times a day',
  doseTimes: ['08:00', '12:00', '16:00', '20:00'],
  instructions: null,
  startDate: '2026-12-01',
  endDate: null,
  status: 'active',
  source: 'manual',
  prescriptionId: null,
  unitsPerDose: null,
  unitsRemaining: null,
  allergyConfirmed: false,
};
const profile = {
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
};

async function open(path: string) {
  startFakeServer({
    'GET /v1/profile': { body: profile },
    'GET /v1/medications': { body: [medicine] },
    'GET /v1/medications/doses': { body: [] },
    'POST /v1/medications/doses': { body: { doses: [], rejected: [] } },
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string, role: 'button' | 'radio' = 'button') =>
  fireEvent.press(await screen.findByRole(role, { name }));
const reminderTitles = () => [...phone.scheduled.values()].map(({ content }) => content.title);

beforeEach(async () => {
  stored.clear();
  phone.reset();
  jest.mocked(Localization.useLocales).mockReturnValue(ENGLISH as never);
  useLanguageStore.setState({ choice: null });
  await i18n.changeLanguage('en');
  i18n.addResourceBundle('te', 'translation', TEXTS);
});
afterEach(() => {
  delete i18n.store.data['te'];
});

describe('the language of the app', () => {
  it('changes on every screen and in the reminders, with English for what is missing', async () => {
    await open('/profile');
    await waitFor(() => expect(reminderTitles()).toContain(i18n.t('medicines.renewTitle')));
    expect(await screen.findByRole('button', { name: 'Family members' })).toBeOnTheScreen();

    await press('Language');
    await press('తెలుగు', 'radio');
    expect(await screen.findByRole('radio', { name: 'ఫోన్ భాష' })).not.toBeChecked();
    expect(screen.getByText(/^Reports, prescriptions and bills stay/)).toBeOnTheScreen();
    await waitFor(() => expect(reminderTitles()).toContain('యాప్ తెరవండి'));
    expect(stored.get('language')).toBe('{"language":"te"}');

    await press('ఫోన్ భాష', 'radio');
    expect(await screen.findByRole('radio', { name: 'Same as my phone' })).toBeChecked();
    expect(stored.has('language')).toBe(false);
  });

  it('is the one chosen before, also when the phone has another', async () => {
    stored.set('language', '{"language":"te"}');
    await open('/profile');
    expect(await screen.findByRole('button', { name: 'కుటుంబ సభ్యులు' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Help and support' })).toBeOnTheScreen();
  });

  it('follows the phone when nothing was chosen', async () => {
    jest.mocked(Localization.useLocales).mockReturnValue(TELUGU as never);
    await open('/profile');
    expect(await screen.findByRole('button', { name: 'కుటుంబ సభ్యులు' })).toBeOnTheScreen();
  });

  it('is not offered as a choice while there is only one', async () => {
    delete i18n.store.data['te'];
    await open('/profile');
    expect(await screen.findByRole('button', { name: 'Help and support' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Language' })).toBeNull();
  });
});

describe('the language of the phone', () => {
  it.each([
    ['te', ['te', 'en']],
    ['te', ['ta', 'te', 'en']],
    ['en', ['ta', null]],
    ['en', []],
  ])('gives %s for %j', (expected, codes) => {
    const locales = codes.map((languageCode) => ({ languageCode }));
    expect(deviceLanguage(['en', 'te'], locales)).toBe(expected);
  });
});
