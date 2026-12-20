import type { DoctorSearch } from '@wellness/contracts';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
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

const SEARCH = '/v1/doctors/search';
const DAY_MS = 24 * 60 * 60_000;
const tomorrow = new Date(Date.now() + 330 * 60_000 + DAY_MS).toISOString().slice(0, 10);
const at = (time: string, day = tomorrow) => `${day}T${time}:00+05:30`;

const AMEERPET = {
  branchId: 'BR-AMP',
  name: 'Wellness Hospitals - Ameerpet',
  city: 'Hyderabad',
  address: 'Opposite Lal Bungalow, Ameerpet, Hyderabad',
  phone: '+914000000100',
  emergencyPhone: '+914000000108',
  mapLocation: null as { latitude: number; longitude: number } | null,
  departments: ['Cardiology', 'ENT'],
};
const KOMPALLY = {
  ...AMEERPET,
  branchId: 'BR-KMP',
  name: 'Wellness Hospitals - Kompally',
  address: 'Suchitra X Road, Kompally',
};
const slot = (time: string, changes: object = {}) => ({
  slotId: `SL-${time}-${JSON.stringify(changes)}`,
  branchId: 'BR-AMP',
  mode: 'in-person',
  startsAt: at(time),
  endsAt: at(time),
  ...changes,
});
const ARJUN = {
  doctorId: 'DR-004',
  name: 'Dr. Arjun Reddy',
  photoUrl: null as string | null,
  gender: 'male',
  specialty: 'Cardiology',
  qualifications: ['MBBS', 'DM (Cardiology)'],
  experienceYears: 18 as number | null,
  languages: ['English', 'Telugu'],
  fees: [
    { branchId: 'BR-AMP', mode: 'in-person', amountPaise: 120_000 },
    { branchId: 'BR-AMP', mode: 'video', amountPaise: 96_050 },
    { branchId: 'BR-KMP', mode: 'in-person', amountPaise: 100_000 },
  ],
};
const PROFILE = {
  ...ARJUN,
  branches: [AMEERPET, KOMPALLY],
  slots: [
    slot('09:00'),
    slot('09:15'),
    slot('18:00', { mode: 'video' }),
    slot('14:00', { branchId: 'BR-KMP', startsAt: at('14:00', '2099-01-05') }),
  ],
};
const found = (...names: string[]) => ({
  body: {
    doctors: names.map((name, index) => ({
      ...ARJUN,
      doctorId: index === 0 ? ARJUN.doctorId : `DR-${index}`,
      name,
      branches: [AMEERPET, KOMPALLY].map(({ branchId, name: branch, city }) => ({
        branchId,
        name: branch,
        city,
      })),
      nextSlot: index === 0 ? slot('09:00') : null,
    })),
    suggestions: [],
    suggestionsFitFilters: true,
    options: { specialties: ['Cardiology', 'ENT'], languages: ['English', 'Telugu'] },
  },
});
const nobody = (suggestionsFitFilters = true) => ({
  body: {
    ...found().body,
    suggestions: [{ specialty: 'ENT', doctorCount: 3 }],
    suggestionsFitFilters,
  },
});

let server: ReturnType<typeof startFakeServer>;

async function open(screenPath: string, routes: Routes = {}) {
  server = startFakeServer({
    'GET /v1/branches': { body: [AMEERPET, KOMPALLY] },
    'GET /v1/doctors/DR-004': { body: PROFILE },
    [`POST ${SEARCH}`]: found('Dr. Arjun Reddy', 'Dr. Kavitha Nair'),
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
const type = async (text: string) =>
  await fireEvent.changeText(await screen.findByLabelText('Doctor, specialty or symptom'), text);
/** The button works once the first results are there. */
async function openFilters() {
  await see(/^\d+ doctors? at/);
  await press('Filters');
}
const searches = () => server.to(SEARCH).map(({ body }) => body as DoctorSearch);
const lastSearch = () => searches().at(-1);

beforeEach(() => stored.clear());
afterEach(() => {
  expect(server.unexpected).toEqual([]);
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

describe('finding a doctor', () => {
  it('opens from the appointments tab and lists the doctors', async () => {
    await open('/appointments');

    await press('Find a doctor');

    await see('2 doctors at 2 branches');
    const details = 'Cardiology · MBBS, DM (Cardiology). Ameerpet, Kompally';
    expect(
      screen.getByRole('button', {
        name: `Dr. Arjun Reddy. ${details}. Next: Tomorrow, 9:00 am · In-person`,
      }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', {
        name: `Dr. Kavitha Nair. ${details}. No free time in the next 14 days`,
      }),
    ).toBeOnTheScreen();
    expect(searches()).toEqual([{}]);
  });

  it('searches for the typed text after a pause, not for every letter', async () => {
    await open('/find-doctor');
    await see('2 doctors at 2 branches');

    await type('che');
    await type('chest pa');
    await type(' chest pain ');

    await waitFor(() => expect(lastSearch()).toEqual({ text: 'chest pain' }));
    expect(searches()).toHaveLength(2);
  });

  it('offers an emergency call as soon as a search sounds like one, even without a connection', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await open('/find-doctor', { [`POST ${SEARCH}`]: 'offline' });
    await type('back pain');
    expect(screen.queryByRole('button', { name: 'Emergency call' })).toBeNull();

    await type('chest pain');

    await see(/^This can be an emergency/);
    await press('Emergency call');
    expect(openURL).toHaveBeenCalledWith('tel:+919559551955');

    await type('');
    expect(screen.queryByRole('button', { name: 'Emergency call' })).toBeNull();
  });

  it('keeps the old results while it searches, and says that it does', async () => {
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    await open('/find-doctor', {
      [`POST ${SEARCH}`]: [
        found('Dr. Arjun Reddy'),
        async () => {
          await waiting;
          return found('Dr. Ravi Teja');
        },
      ],
    });
    await see('1 doctor at 2 branches');

    await type('ravi');
    await waitFor(() => expect(searches()).toHaveLength(2));
    await see('Searching…');
    await see('Dr. Arjun Reddy');

    await act(async () => answer());
    await see('Dr. Ravi Teja');
    expect(screen.queryByText('Dr. Arjun Reddy')).toBeNull();
  });

  it('offers related specialties when nobody is found, and searches for the chosen one', async () => {
    await open('/find-doctor', {
      [`POST ${SEARCH}`]: ({ body }) =>
        (body as DoctorSearch).text ? nobody() : found('Dr. Ravi Teja'),
    });
    await type('knee clicking');
    await see('No doctors match “knee clicking”.');
    await see('Try a related specialty:');

    await press('ENT (3)');

    await see('Dr. Ravi Teja');
    expect(lastSearch()).toEqual({ specialty: 'ENT' });
    expect(screen.getByLabelText('Doctor, specialty or symptom')).toHaveProp('value', '');
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeOnTheScreen();
  });

  it('explains a failed search and tries again', async () => {
    const down = { status: 503, body: { code: 'HOSPITAL_UNAVAILABLE', message: 'x' } };
    await open('/find-doctor', {
      [`POST ${SEARCH}`]: [down, down, found('Dr. Arjun Reddy')],
    });

    await fireEvent.press(
      await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 }),
    );

    await see('1 doctor at 2 branches');
  });
});

describe('filters', () => {
  it.each([
    ['Branch', 'Ameerpet', { branchId: 'BR-AMP' }],
    ['Consultation type', 'Video', { mode: 'video' }],
    ['Specialty', 'Cardiology', { specialty: 'Cardiology' }],
    ['Language', 'Telugu', { language: 'Telugu' }],
    ['Doctor gender', 'Female', { gender: 'female' }],
    ['Consultation fee', 'Under ₹500', { maxFeePaise: 49_999 }],
    ['Consultation fee', '₹500 to ₹1,000', { minFeePaise: 50_000, maxFeePaise: 100_000 }],
    ['Consultation fee', 'Over ₹1,000', { minFeePaise: 100_001 }],
  ])('filters by %s: %s', async (_, option, expected) => {
    await open('/find-doctor');
    await openFilters();
    await press(option, 'radio');
    await press('Show 2 doctors');

    expect(lastSearch()).toEqual(expected);
    await see(option);
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeOnTheScreen();
  });

  it('combines filters with the text, and clears them', async () => {
    await open('/find-doctor');
    await type('fever');
    await waitFor(() => expect(lastSearch()).toEqual({ text: 'fever' }));
    await openFilters();
    await press('Video', 'radio');
    await press('Kompally', 'radio');
    await press('Show 2 doctors');

    await see('Kompally · Video');
    await see('2 doctors');
    expect(lastSearch()).toEqual({ text: 'fever', mode: 'video', branchId: 'BR-KMP' });

    await press('Clear filters');
    await waitFor(() => expect(screen.queryByText('Kompally · Video')).toBeNull());
    expect(screen.getByRole('button', { name: 'Filters' })).toBeOnTheScreen();
  });

  it('changes nothing when the sheet is cancelled', async () => {
    await open('/find-doctor');
    await openFilters();
    await press('Video', 'radio');
    await press('Cancel');

    expect(await screen.findByRole('button', { name: 'Filters' })).toBeOnTheScreen();
  });

  it('warns before applying filters that fit nobody, and drops them with a suggestion', async () => {
    await open('/find-doctor', {
      [`POST ${SEARCH}`]: ({ body }) =>
        (body as DoctorSearch).mode ? nobody(false) : found('Dr. Arjun Reddy'),
    });
    await openFilters();
    await press('Video', 'radio');
    await press('No doctors fit these filters');
    await see('No doctors match. Your filters may be hiding some.');
    await see('Try one of these specialties without your filters:');

    await press('ENT (3)');

    await see('Dr. Arjun Reddy');
    expect(lastSearch()).toEqual({ specialty: 'ENT' });
  });

  it('never covers the lock screen, and is still there after unlocking', async () => {
    await open('/find-doctor');
    await openFilters();
    await press('Video', 'radio');

    await act(async () => useLockStore.setState({ status: 'locked' }));
    expect(screen.queryByRole('radio', { name: 'Video', includeHiddenElements: true })).toBeNull();

    await act(async () => useLockStore.setState({ status: 'unlocked' }));
    expect(await screen.findByRole('radio', { name: 'Video' })).toBeChecked();
  });
});

describe('a doctor', () => {
  it('opens from the results with details, fees and free times by day', async () => {
    await open('/find-doctor');
    await press(/^Dr\. Arjun Reddy/);

    await see('18 years');
    await see('English, Telugu');
    await see('In-person ₹1,200 · Video ₹960.50');
    await see('In-person ₹1,000');
    expect(screen.getByRole('radio', { name: 'Tomorrow' })).toBeChecked();
    await see('In-person · Ameerpet');
    await see('9:00 am, 9:15 am');
    await see('Video · Ameerpet');
    await see('6:00 pm');

    await press('Mon, 5 Jan', 'radio');

    await see('In-person · Kompally');
    await see('2:00 pm');
    expect(screen.queryByText('6:00 pm')).toBeNull();
  });

  it('says that booking is not ready yet', async () => {
    await open('/doctor?id=DR-004');

    await press('Book appointment');

    await see(/^Booking in the app is not ready yet/);
  });

  it('copes with a full calendar and missing details', async () => {
    await open('/doctor?id=DR-004', {
      'GET /v1/doctors/DR-004': { body: { ...PROFILE, slots: [], experienceYears: null } },
    });

    await see('No free time in the next 14 days');
    expect(screen.queryByText('Experience')).toBeNull();
  });

  it('shows the photo, and the initials if it does not load', async () => {
    const photoUrl = 'https://example.org/arjun.jpg';
    await open('/doctor?id=DR-004', {
      'GET /v1/doctors/DR-004': { body: { ...PROFILE, photoUrl } },
    });
    await see('18 years');
    expect(screen.queryByText('AR', { includeHiddenElements: true })).toBeNull();

    const photo = screen.container.queryAll(
      ({ props }) => (props.source as { uri?: string } | undefined)?.uri === photoUrl,
    )[0]!;
    await fireEvent(photo, 'error');

    expect(screen.getByText('AR', { includeHiddenElements: true })).toBeTruthy();
  });

  it('explains that a doctor is gone', async () => {
    const gone = { status: 404, body: { code: 'DOCTOR_NOT_FOUND', message: 'x' } };
    await open('/doctor?id=DR-004', { 'GET /v1/doctors/DR-004': gone });

    expect(
      await screen.findByText(/^This doctor is no longer listed/, {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
  });
});

describe('branches', () => {
  it('lists them, and opens directions and the dialer', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await open('/appointments');
    await press('Our branches');
    await press(/^Ameerpet\. Opposite Lal Bungalow/);
    await see(/^Cardiology\s+ENT$/);

    await press('Directions');
    await press('Call this branch');

    const [[maps], [phone]] = openURL.mock.calls as [[string], [string]];
    const place = `${AMEERPET.name}, ${AMEERPET.address}`;
    const { searchParams } = new URL(maps);
    expect(searchParams.get('daddr') ?? searchParams.get('destination')).toBe(place);
    expect(phone).toBe('tel:+914000000100');
  });

  it('uses the exact map location when there is one', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const mapLocation = { latitude: 17.5, longitude: 78.25 };
    await open('/branch?id=BR-AMP', {
      'GET /v1/branches': { body: [{ ...AMEERPET, mapLocation }] },
    });

    await press('Directions');

    expect(decodeURIComponent(openURL.mock.calls[0]![0])).toMatch(/=17\.5,78\.25$/);
  });

  it('says so when the phone has no app for it', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no app'));
    await open('/branch?id=BR-AMP');
    await press('Directions');
    await see('Could not open the maps app.');
    await press('Call this branch');
    await see('Could not open the phone app. The number is +914000000100.');
  });

  it('says that an unknown branch is not listed', async () => {
    await open('/branch?id=BR-XXX');

    await see('This branch is no longer listed.');
  });
});
