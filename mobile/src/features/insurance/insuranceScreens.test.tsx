import type { Claim, InsurancePolicy } from '@wellness/contracts';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { useLockStore } from '@/features/lock/lockStore';
import { useSessionStore } from '@/store/session';
import { files } from '@/testing/fakeFiles';
import { startFakeServer } from '@/testing/fakeServer';

jest.mock('expo-secure-store', () => jest.requireActual('@/testing/fakeSecureStore'));
jest.mock('expo-crypto', () => jest.requireActual('@/testing/fakeCrypto'));
jest.mock('expo-local-authentication', () => jest.requireActual('@/testing/fakeBiometrics'));
jest.mock('expo-file-system', () => jest.requireActual('@/testing/fakeFiles'));

const mockPhone = { camera: true, taken: 0 };
const PHOTOS = 'file:///cache/ImagePicker';
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: async () => ({ granted: mockPhone.camera }),
  launchCameraAsync: async () => ({ assets: null }),
  launchImageLibraryAsync: async () => {
    const uri = `file:///cache/ImagePicker/${++mockPhone.taken}.jpg`;
    jest.requireActual('@/testing/fakeFiles').files.set(uri, 'photo');
    return { assets: [{ uri, mimeType: 'image/jpeg' }] };
  },
}));
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: async () => {
    const uri = 'file:///cache/DocumentPicker/old papers.pdf';
    jest.requireActual('@/testing/fakeFiles').files.set(uri, 'pdf');
    return { assets: [{ uri }] };
  },
}));

// The first test also loads the whole app, which can take longer than the usual 5 seconds.
jest.setTimeout(60_000);

const BRANCH = { branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet', city: 'Hyderabad' };
const POLICY_ID = '7b0c1f0e-6f57-4d3e-9a53-0d6f2f1f0a01';
const INSURERS = [
  { insurerId: 'I-1', name: 'Suraksha General', kind: 'insurer', cashlessBranchIds: ['BR-AMP'] },
  { insurerId: 'I-2', name: 'Bharosa Mutual', kind: 'insurer', cashlessBranchIds: [] },
];
const policy = (changes: Partial<InsurancePolicy> = {}): InsurancePolicy => ({
  id: POLICY_ID,
  insurer: { insurerId: 'I-1', name: 'Suraksha General' },
  policyNumberEnding: '4471',
  holderName: 'Ravi Kumar',
  validFrom: '2026-04-01',
  validTo: '2099-03-31',
  status: 'verified',
  rejectionReason: null,
  cashlessAvailable: true,
  cashlessBranches: [BRANCH],
  coverage: {
    sumInsuredPaise: 50_000_000,
    availablePaise: null,
    coPayPercent: 10,
    roomRentLimitPaise: 500_000,
    updatedAt: '2026-12-02T06:00:00.000Z',
  },
  ...changes,
});
const claim = (changes: Partial<Claim> = {}): Claim => ({
  claimId: 'CL-8812',
  kind: 'pre-authorization',
  type: 'cashless',
  status: 'query-raised',
  insurer: { insurerId: 'I-1', name: 'Suraksha General' },
  policyNumberEnding: '4471',
  branch: BRANCH,
  claimedPaise: 12_000_000,
  approvedPaise: null,
  canUpload: true,
  submittedAt: '2026-12-10T06:00:00.000Z',
  updatedAt: '2026-12-12T06:00:00.000Z',
  query: {
    message: 'Please send the earlier consultation papers.',
    requestedDocuments: ['Consultation papers'],
    raisedAt: '2026-12-12T06:00:00.000Z',
  },
  documents: [],
  ...changes,
});

const INSURER_LIST = { 'GET /v1/insurance/insurers': { body: INSURERS } };
const POLICIES = 'GET /v1/insurance/policies';
const CLAIMS = 'GET /v1/insurance/claims';
const CLAIM = 'GET /v1/insurance/claims/CL-8812';

type Sent = { uri: string; type: string; name: string };
let forms: Record<string, string | Sent>[] = [];
let server: ReturnType<typeof startFakeServer>;

async function open(path: string, routes: Parameters<typeof startFakeServer>[0]) {
  server = startFakeServer(routes);
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: 'p' };
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: 'p' });
  useLockStore.setState({ status: 'setup', hasOpened: true, isCovered: false });
  await useLockStore.getState().setUp('2580', false);
  await renderRouter('./src/app', { initialUrl: path });
}

const press = async (name: string | RegExp, role: 'button' | 'radio' = 'button') =>
  fireEvent.press(await screen.findByRole(role, { name }));
const enter = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
async function addPhoto(of: string) {
  await press(`Add: ${of}`);
  await press('Choose a photo');
  expect(await screen.findByLabelText(`Photo: ${of}`)).toBeOnTheScreen();
}

beforeEach(() => {
  files.clear();
  mockPhone.camera = true;
  forms = [];
  // The phone's own form takes a file as an object, which the one of Node does not.
  globalThis.FormData = class {
    constructor() {
      forms.push({});
    }
    append(name: string, value: string | Sent) {
      forms.at(-1)![name] = value;
    }
  } as unknown as typeof FormData;
});
afterEach(() => expect(server.unexpected).toEqual([]));

describe('the insurance screen', () => {
  it('lists the policies and claims, with their status', async () => {
    await open('/insurance', {
      [POLICIES]: {
        body: [policy(), policy({ id: POLICY_ID.replace('7', '8'), status: 'expired' })],
      },
      [CLAIMS]: {
        body: [
          claim(),
          claim({
            claimId: 'CL-2',
            kind: 'claim',
            type: 'reimbursement',
            status: 'partially-approved',
            approvedPaise: 4_000_000,
            query: null,
          }),
        ],
      },
    });
    const rows = async (name: RegExp) =>
      expect(await screen.findByRole('button', { name })).toBeOnTheScreen();
    await rows(/Suraksha General.*4471.*Verified/);
    await rows(/Suraksha General.*4471.*Expired/);
    await rows(/Approval request CL-8812.*Cashless.*The insurer has a question/);
    await rows(/Claim CL-2.*Reimbursement.*Partly approved · ₹40,000/);
  });

  it('says so when there is nothing, and keeps the rest when one part fails', async () => {
    await open('/insurance', { [POLICIES]: { body: [] }, [CLAIMS]: { status: 503 } });
    await see('You have not added an insurance policy yet.');
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  });
});

describe('a policy', () => {
  it('shows what is covered, and what is not known', async () => {
    await open(`/policy?id=${POLICY_ID}`, { [POLICIES]: { body: [policy()] } });
    await see('₹5,00,000');
    await see('10%');
    await see('₹5,000 a day');
    await see('Not known');
    await see(/Last updated by the insurance desk on 2 Dec/);
  });

  it('says why it was rejected, and shows no cover', async () => {
    await open(`/policy?id=${POLICY_ID}`, {
      [POLICIES]: {
        body: [
          policy({ status: 'rejected', rejectionReason: 'Name does not match.', coverage: null }),
        ],
      },
    });
    await see(/could not accept.*Name does not match\./);
    expect(screen.queryByText('What is covered')).toBeNull();
  });

  it('is added with pictures of the card, and says when there is no cashless treatment', async () => {
    const added = policy({
      insurer: { insurerId: 'I-2', name: 'Bharosa Mutual' },
      status: 'pending',
      cashlessAvailable: false,
      cashlessBranches: [],
      coverage: null,
    });
    await open('/edit-policy', {
      ...INSURER_LIST,
      [POLICIES]: [{ body: [] }, { body: [added] }],
      'POST /v1/insurance/policies': ['offline', { status: 201, body: added }],
    });
    await press('Save and send for verification');
    await see('Choose the insurer.');
    expect(await screen.findAllByText('Add a photo or a PDF.')).toHaveLength(2);

    await press('Bharosa Mutual, No cashless treatment', 'radio');
    expect(screen.queryByRole('radio', { name: 'Suraksha General' })).toBeNull();
    await enter('Policy number', 'BM/2026-0932');
    await enter("Policyholder's name", 'Ravi Kumar');
    await enter('Valid from', '01042026');
    await enter('Valid until', '31032025');
    await see('This is before the first day.');
    await enter('Valid until', '31032099');
    await addPhoto('Front of the card');
    await addPhoto('Back of the card');
    await press('Save and send for verification');
    await see(/could not reach the hospital/);
    await press('Save and send for verification');
    await see(/cashless treatment is not available/);

    const [first, second] = forms;
    expect(second).toEqual({
      id: first!.id,
      insurerId: 'I-2',
      policyNumber: 'BM/2026-0932',
      holderName: 'Ravi Kumar',
      validFrom: '2026-04-01',
      validTo: '2099-03-31',
      front: { uri: expect.stringContaining(PHOTOS), type: 'image/jpeg', name: 'front.jpg' },
      back: { uri: expect.stringContaining(PHOTOS), type: 'image/jpeg', name: 'back.jpg' },
    });
    expect(files.size).toBe(0);
  });

  it('that has expired is updated with only what is new', async () => {
    await open(`/edit-policy?id=${POLICY_ID}`, {
      ...INSURER_LIST,
      [POLICIES]: { body: [policy({ status: 'expired', validTo: '2026-03-31' })] },
      [`PATCH /v1/insurance/policies/${POLICY_ID}`]: { body: policy({ status: 'pending' }) },
    });
    await see(/number now ends in 4471/);
    await enter('Valid from', '01042026');
    await enter('Valid until', '31032099');
    await press('Save and send for verification');
    await waitFor(() => expect(forms).toEqual([{ validTo: '2099-03-31' }]));
  });

  it('explains what to do when the camera is not allowed', async () => {
    mockPhone.camera = false;
    await open('/edit-policy', { ...INSURER_LIST, [POLICIES]: { body: [] } });
    await press('Add: Front of the card');
    await press('Take a photo');
    await see(/may not use the camera/);
  });
});

describe('a claim', () => {
  it('shows the question of the insurer and sends the document it asks for', async () => {
    const answered = claim({
      documents: [
        {
          documentId: 'D-1',
          documentType: 'Consultation papers',
          uploadedAt: '2026-12-13T06:00:00.000Z',
        },
      ],
    });
    await open('/claim?id=CL-8812', {
      [CLAIM]: [{ body: claim() }, { body: answered }],
      'POST /v1/insurance/claims/CL-8812/documents': { status: 201, body: answered },
    });
    await see('The insurer asks: Please send the earlier consultation papers.');
    expect(screen.getByRole('button', { name: 'Send to the insurance desk' })).toBeDisabled();
    await press('Add: Document');
    await press('Choose a PDF');
    await see('A PDF has been added.');
    await press('Send to the insurance desk');
    await see('Documents you have sent');
    expect(forms).toEqual([
      {
        id: expect.any(String),
        documentType: 'Consultation papers',
        file: { uri: expect.any(String), type: 'application/pdf', name: 'file.pdf' },
      },
    ]);
    expect(files.size).toBe(0);
  });

  it('takes no more documents once the insurer has decided', async () => {
    await open('/claim?id=CL-8812', {
      [CLAIM]: {
        body: claim({
          status: 'approved',
          approvedPaise: 9_000_000,
          query: null,
          canUpload: false,
        }),
      },
    });
    await see('Approved · ₹90,000');
    await see(/no more documents can be added/);
    expect(screen.queryByText('Send a document')).toBeNull();
  });
});
