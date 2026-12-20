import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import * as IntentLauncher from 'expo-intent-launcher';
import * as ScreenCapture from 'expo-screen-capture';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { useLockStore } from '@/features/lock/lockStore';
import { formatDateTime } from '@/lib/dates';
import { useSessionStore } from '@/store/session';
import { files } from '@/testing/fakeFiles';
import { stored } from '@/testing/fakeSecureStore';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-file-system', () => jest.requireActual('@/testing/fakeFiles'));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async () => undefined),
  allowScreenCaptureAsync: jest.fn(async () => undefined),
  enableAppSwitcherProtectionAsync: jest.fn(async () => undefined),
}));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

type Routes = Parameters<typeof startFakeServer>[0];

const REPORT = 'GET /v1/reports/R-1';
const PDF = 'GET /v1/reports/R-1/pdf';
const ADD = 'POST /v1/medications/from-prescription';
const PIN = '2580';
const DAY = '2026-12-08T09:00:00+05:30';
const origin = {
  doctor: { doctorId: 'DR-004', name: 'Dr. Arjun Reddy', specialty: 'Cardiology' },
  branch: { branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet', city: 'Hyderabad' },
};
const report = (changes: object = {}) => ({
  reportId: 'R-1',
  title: 'Lipid profile',
  status: 'final',
  collectedAt: DAY,
  expectedAt: null,
  reportedAt: DAY,
  canDownload: true,
  needsUnlock: false,
  ...origin,
  results: [
    { name: 'LDL', value: '162', unit: 'mg/dL', referenceRange: '< 100', flag: 'high' },
    { name: 'HDL', value: '48', unit: 'mg/dL', referenceRange: '> 40', flag: 'normal' },
  ],
  ...changes,
});
const prescription = {
  prescriptionId: 'P-1',
  issuedAt: DAY,
  medicineNames: ['Atorvastatin 20 mg'],
  canOrder: true,
  ...origin,
  items: [
    {
      itemId: 'I-1',
      medicineName: 'Atorvastatin 20 mg',
      dose: '1 tablet',
      frequency: 'At night',
      durationDays: 30,
      instructions: null,
      refillable: true,
    },
  ],
};
const visit = {
  visitId: 'V-1',
  type: 'inpatient',
  startedAt: DAY,
  endedAt: '2026-12-11T09:00:00+05:30',
  hasDischargeSummary: true,
  ...origin,
  summary: 'Rest for a week.',
  hasClaimDocuments: false,
};

let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Routes) {
  server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp(PIN, false);
  stored.set('session', JSON.stringify(session));
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string | RegExp, role: 'button' | 'checkbox' | 'radio' = 'button') =>
  await fireEvent.press(await screen.findByRole(role, { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const has = (text: string | RegExp) => screen.queryByText(text) !== null;

beforeEach(() => {
  Platform.OS = 'android';
  stored.clear();
  files.clear();
  jest.clearAllMocks();
});
afterEach(() => expect(server.unexpected).toEqual([]));

describe('the records tab', () => {
  it('lists reports, prescriptions and visits of the active profile', async () => {
    await open('/records', {
      'GET /v1/reports': {
        body: [report(), report({ reportId: 'R-2', title: 'Biopsy', status: 'awaiting-review' })],
      },
      'GET /v1/prescriptions': { body: [prescription] },
      'GET /v1/visits': { body: [visit] },
      'GET /v1/visits/V-1': { body: visit },
    });

    const names = ['Lipid profile. Ameerpet · 8 Dec 2026. Ready'];
    names.push('Biopsy. Ameerpet · 8 Dec 2026. Awaiting doctor review');
    for (const name of names) expect(await screen.findByRole('button', { name })).toBeTruthy();
    expect(server.to('/v1/reports')[0]!.profileId).toBe('p');

    await press('Prescriptions', 'radio');
    const line = 'Dr. Arjun Reddy. Ameerpet · 8 Dec 2026. Atorvastatin 20 mg';
    expect(await screen.findByRole('button', { name: line })).toBeTruthy();
    await press('Visits', 'radio');
    await press(/^Hospital stay\. .*Discharge summary$/);
    expect(screen).toHavePathname('/visit');
  });

  it('says so when there is nothing, or when the hospital cannot be reached', async () => {
    const down = { status: 503, body: { code: 'HOSPITAL_UNAVAILABLE' } };
    await open('/records', { 'GET /v1/reports': [down, down, { body: [] }] });
    await waitFor(() => expect(has(/hospital's system is not available/)).toBe(true), {
      timeout: 5_000,
    });
    await press('Try again');
    await see('There are no reports yet.');
  });

  it('blocks screenshots while it is in front', async () => {
    await open('/records', { 'GET /v1/reports': { body: [] } });
    await see('There are no reports yet.');
    expect(ScreenCapture.preventScreenCaptureAsync).toHaveBeenCalledTimes(1);
    expect(ScreenCapture.allowScreenCaptureAsync).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Appointments'));
    await waitFor(() => expect(ScreenCapture.allowScreenCaptureAsync).toHaveBeenCalledTimes(1));
  });
});

describe('a report', () => {
  it('shows the results and marks those outside the normal range', async () => {
    await open('/report?id=R-1', { [REPORT]: { body: report() } });
    await see('162 mg/dL · High');
    await see('48 mg/dL');
    await see('Normal range: < 100');
    await see('Ordered by Dr. Arjun Reddy');
    expect(ScreenCapture.preventScreenCaptureAsync).toHaveBeenCalled();
  });

  it('says when a pending one is expected', async () => {
    const expectedAt = '2026-12-21T18:00:00+05:30';
    const pending = report({ status: 'pending', expectedAt, results: [], canDownload: false });
    await open('/report?id=R-1', { [REPORT]: { body: pending } });
    await see(/is being prepared/);
    await see(`Expected by ${formatDateTime(expectedAt)}`);
    expect(has('Results')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Open PDF' })).toBeNull();
  });

  it.each([
    ['awaiting-review', /will appear here once they release it/],
    ['collect-from-doctor', /collect this report from your doctor/],
  ])('shows no results while it is %s', async (status, text) => {
    const held = report({ status, results: [], canDownload: false });
    await open('/report?id=R-1', { [REPORT]: { body: held } });
    await see(text);
    expect(screen.getByRole('button', { name: 'Book a visit with your doctor' })).toBeTruthy();
    expect(has('Results')).toBe(false);
  });

  it('asks for the PIN before a released sensitive one', async () => {
    await open('/report?id=R-1', {
      [REPORT]: ({ stepUp }) =>
        stepUp === 'pass'
          ? { body: report({ needsUnlock: true }) }
          : { status: 403, body: { code: 'STEP_UP_REQUIRED', message: 'x' } },
      'POST /v1/auth/step-up': { body: { token: 'pass', expiresInSeconds: 300 } },
    });
    await see('Confirm that it is you');
    expect(has('Lipid profile')).toBe(false);

    await fireEvent.changeText(screen.getByLabelText('4-digit PIN'), '1111');
    await see(/4 tries left/);
    expect(has('Lipid profile')).toBe(false);
    await fireEvent.changeText(screen.getByLabelText('4-digit PIN'), PIN);
    await see('Lipid profile');
  });
});

describe('a document', () => {
  const routes = { [REPORT]: { body: report() }, [PDF]: { body: '%PDF-1' } };
  const FILE = 'file:///cache/documents/report.pdf';

  it('opens in the PDF viewer of the phone, and its copy is removed when the app locks', async () => {
    await open('/report?id=R-1', routes);
    await press('Open PDF');
    await waitFor(() =>
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith('android.intent.action.VIEW', {
        data: FILE.replace('file', 'content'),
        flags: 1,
        type: 'application/pdf',
      }),
    );
    expect([...files]).toEqual([[FILE, '%PDF-1']]);
    expect(server.to('/v1/reports/R-1/pdf')[0]!.profileId).toBe('p');

    await act(async () => useLockStore.setState({ status: 'locked' }));
    expect([...files]).toEqual([]);
  });

  it('says so when no app can open it', async () => {
    jest.mocked(IntentLauncher.startActivityAsync).mockRejectedValueOnce(new Error('none'));
    await open('/report?id=R-1', routes);
    await press('Open PDF');
    await see(/has no app that can open a PDF/);
  });

  it('is shared after a warning that can be turned off', async () => {
    await open('/report?id=R-1', routes);
    await press('Share PDF');
    await see(/no longer protected by this app/);
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
    await press('Do not show this message again', 'checkbox');
    await press('Share PDF');
    await waitFor(() =>
      expect(Sharing.shareAsync).toHaveBeenCalledWith(FILE, { mimeType: 'application/pdf' }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Share PDF' })).toBeEnabled());
    await press('Share PDF');
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledTimes(2));
    expect(has(/no longer protected/)).toBe(false);
  });

  it('is opened on an iPhone after the same warning, because that uses the share sheet', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'ios');
    try {
      await open('/report?id=R-1', routes);
      await press('Open PDF');
      await see(/no longer protected by this app/);
      expect(Sharing.shareAsync).not.toHaveBeenCalled();
      await press('Open PDF');
      await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledTimes(1));
    } finally {
      platform.restore();
    }
  });

  it('explains it when the download fails', async () => {
    await open('/report?id=R-1', { ...routes, [PDF]: 'offline' });
    await press('Open PDF');
    await see(/could not reach the hospital/);
    expect([...files]).toEqual([]);
  });
});

describe('a prescription', () => {
  const PATH = '/prescription?id=P-1';
  const GET = 'GET /v1/prescriptions/P-1';
  const medicine = {
    id: 'm1',
    name: 'Atorvastatin 20 mg',
    dosage: '1 tablet',
    frequency: 'At night',
    doseTimes: ['21:00'],
    instructions: null,
    startDate: '2026-12-08',
    endDate: '2027-01-06',
    status: 'active',
    source: 'prescription',
    prescriptionId: 'P-1',
    unitsPerDose: null,
    unitsRemaining: null,
    allergyConfirmed: false,
  };

  it('shows the medicines and offers to order them', async () => {
    await open(PATH, { [GET]: { body: prescription } });
    await see('1 tablet · At night · 30 days');
    expect(await screen.findByRole('button', { name: 'Order from pharmacy' })).toBeOnTheScreen();
  });

  it('adds them to the medicines', async () => {
    await open(PATH, {
      [GET]: { body: prescription },
      [ADD]: { status: 201, body: { medications: [medicine], ended: ['Paracetamol'] } },
    });
    await press('Add to my medicines');
    await see('These are in your medicines now: Atorvastatin 20 mg.');
    await see('Left out, because the course is over: Paracetamol.');
  });

  it('warns about an allergy, and adds it only when the patient insists', async () => {
    const matches = [{ name: 'Atorvastatin 20 mg', allergies: ['atorvastatin'] }];
    await open(PATH, {
      [GET]: { body: prescription },
      [ADD]: [
        { status: 409, body: { code: 'ALLERGY_MATCH', matches } },
        { status: 409, body: { code: 'ALLERGY_MATCH', matches } },
        { status: 201, body: { medications: [medicine], ended: [] } },
      ],
    });
    await press('Add to my medicines');
    await see('Atorvastatin 20 mg may contain something you are allergic to: atorvastatin.');
    await press('Do not add it');
    await press('Add to my medicines');
    await press('Add it anyway');
    await see(/These are in your medicines now/);
    expect(server.to('/v1/medications/from-prescription').map(({ body }) => body)).toEqual([
      { prescriptionId: 'P-1', confirmAllergyMatch: false },
      { prescriptionId: 'P-1', confirmAllergyMatch: false },
      { prescriptionId: 'P-1', confirmAllergyMatch: true },
    ]);
  });
});

it('shows a hospital stay with its discharge summary', async () => {
  await open('/visit?id=V-1', {
    'GET /v1/visits/V-1': { body: visit },
    'GET /v1/visits/V-1/discharge-summary': { body: '%PDF-2' },
  });
  await see('Hospital stay');
  await see('11 Dec 2026');
  await see('Rest for a week.');
  expect(screen.queryByText('Claim the money back')).toBeNull();
  await press('Open discharge summary');
  await waitFor(() => expect([...files.values()]).toEqual(['%PDF-2']));
});

it('offers the documents for an insurance claim, and says what is not in them', async () => {
  await open('/visit?id=V-1', {
    'GET /v1/visits/V-1': {
      body: { ...visit, hasDischargeSummary: false, hasClaimDocuments: true },
    },
    'GET /v1/visits/V-1/claim-documents': { body: '%PDF-claim' },
  });
  await see(/^Sensitive reports, .* are not in it/);
  await press('Download claim documents');
  await waitFor(() => expect([...files.values()]).toEqual(['%PDF-claim']));
});
