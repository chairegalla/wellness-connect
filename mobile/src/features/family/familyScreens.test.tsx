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

const OWN = {
  id: 'profile-1',
  hisPatientId: 'MRN-100234',
  fullName: 'Asha Rao',
  dateOfBirth: '1988-07-09',
  gender: 'female',
  mobile: '+919876543210',
  email: null,
  address: null,
  bloodGroup: null,
  allergies: [],
  emergencyContact: null,
};
const CHILD = {
  ...OWN,
  id: 'profile-2',
  hisPatientId: 'MRN-100777',
  fullName: 'Anya Rao',
  dateOfBirth: `${new Date().getFullYear() - 9}-01-01`,
  mobile: null,
  allergies: ['Peanuts'],
};
const member = (changes: object = {}) => ({
  id: CHILD.id,
  hisPatientId: CHILD.hisPatientId,
  fullName: CHILD.fullName,
  dateOfBirth: CHILD.dateOfBirth,
  gender: 'female',
  relationship: 'child',
  linkedAt: '2026-12-01T05:00:00Z',
  isShared: false,
  adultConsent: null,
  ...changes,
});
const family = (...members: object[]) => ({
  body: { members, limit: 6, guardianConsentVersion: '1.0' },
});
const refused = (status: number, code: string) => ({ status, body: { code, message: code } });

const REQUESTS = '/v1/family/requests';
const SEND = `${REQUESTS}/request-1/send-code`;
const APPROVE = `${REQUESTS}/request-1/approve`;
const YOU = { approver: 'you', mobile: '+919876543210' };
const OWNER = { approver: 'number-owner', mobile: '+919123456789' };
const DONE = { body: { nextApproval: null, member: member() } };
const adding = (nextApproval: object): Routes => ({
  [`POST ${REQUESTS}`]: {
    status: 201,
    body: { id: 'request-1', expiresInSeconds: 600, nextApproval },
  },
  [`POST ${SEND}`]: { status: 202, body: { expiresInSeconds: 300 } },
});

let server: ReturnType<typeof startFakeServer>;

async function open(screenPath: string, routes: Routes = {}) {
  server = startFakeServer({
    'GET /v1/profile': ({ profileId }) => ({ body: profileId === CHILD.id ? CHILD : OWN }),
    'GET /v1/family': family(member()),
    'GET /v1/branches': { body: [] },
    ...routes,
  });
  const session = { accessToken: 'a', refreshToken: 'r', accountId: 'acc', profileId: OWN.id };
  stored.set('session', JSON.stringify(session));
  useSessionStore.setState({ status: 'signedIn', session, activeProfileId: OWN.id });
  useLockStore.setState({ status: 'unlocked', hasOpened: true });
  await renderRouter('./src/app', { initialUrl: screenPath });
}

const press = async (name: string | RegExp, role = 'button') =>
  await fireEvent.press(await screen.findByRole(role as 'button', { name }));
const see = async (text: string | RegExp) =>
  expect(await screen.findByText(text)).toBeOnTheScreen();
const type = async (label: string | RegExp, text: string) =>
  await fireEvent.changeText(await screen.findByLabelText(label), text);
const profileCalls = () => server.to('/v1/profile').map(({ profileId }) => profileId);

const BANNER = 'You are viewing Anya Rao (child)';

async function switchToChild() {
  await press(/^Switch profile/);
  await press(/^Anya Rao/, 'radio');
  await see(BANNER);
}

async function enterPerson(dateOfBirth: string, relationship: string) {
  await type('Full name', 'Anya Rao');
  await type('Date of birth', dateOfBirth);
  await press('Female', 'radio');
  await press(relationship, 'radio');
}
const CHILD_BIRTH = `01/01/${CHILD.dateOfBirth.slice(0, 4)}`;

beforeEach(() => {
  stored.clear();
  useSessionStore.setState(useSessionStore.getInitialState(), true);
  useLockStore.setState(useLockStore.getInitialState(), true);
});

afterEach(() => {
  expect(server.unexpected).toEqual([]);
});

describe('switching profiles', () => {
  it('loads the data of the other person and shows the banner, and back', async () => {
    await open('/profile');
    await see('Asha Rao');
    expect(screen.queryByText(/You are viewing/)).toBeNull();
    expect(profileCalls()).toEqual([OWN.id]);

    await switchToChild();
    await see('Peanuts');
    expect(screen.queryByText('Asha Rao')).toBeNull();
    expect(profileCalls()).toEqual([OWN.id, CHILD.id]);

    await press(/^Switch profile/);
    await press('You', 'radio');
    await see('Asha Rao');
    expect(screen.queryByText(BANNER)).toBeNull();
    expect(screen.queryByText('Peanuts')).toBeNull();
  });

  it('never shows the earlier person while the next one is loading', async () => {
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    await open('/profile', {
      'GET /v1/profile': async ({ profileId }) => {
        if (profileId !== CHILD.id) return { body: OWN };
        await waiting;
        return { body: CHILD };
      },
    });
    await see('Asha Rao');
    await switchToChild();
    expect(screen.queryByText('Asha Rao')).toBeNull();
    await act(async () => answer());
    await see('Peanuts');
  });

  it.each(['/', '/appointments', '/records', '/pharmacy'])(
    'shows the banner on %s',
    async (tab) => {
      await open(tab);
      await switchToChild();
    },
  );

  it('saves changes to the person who is active', async () => {
    await open('/profile', { 'PATCH /v1/profile': { body: { ...CHILD, bloodGroup: 'O+' } } });
    await switchToChild();
    await see(/^Their name, date of birth/);
    await press('Edit details');
    await press('O+', 'radio');
    await press('Save');
    await see('O+');
    const patch = server.calls.find(({ method }) => method === 'PATCH');
    expect(patch?.profileId).toBe(CHILD.id);
  });

  it('goes back to the own profile when the access has ended', async () => {
    await open('/profile', {
      'GET /v1/profile': ({ profileId }) =>
        profileId === CHILD.id ? refused(403, 'PROFILE_NOT_LINKED') : { body: OWN },
    });
    await press(/^Switch profile/);
    await press(/^Anya Rao/, 'radio');
    await see(/You no longer have access to the records of Anya Rao/);
    await see('Asha Rao');
    await press('OK');
    expect(screen.queryByText(/You no longer have access/)).toBeNull();
  });
});

it('goes back to the own profile when the consent about the active member is withdrawn', async () => {
  let isLinked = true;
  const consent = (withdrawnAt: string | null) => ({
    id: 'consent-1',
    type: 'GUARDIAN',
    textVersion: '1.0',
    grantedAt: '2026-12-01T05:00:00Z',
    withdrawnAt,
    personName: 'Anya Rao',
  });
  await open('/profile', {
    'GET /v1/profile': ({ profileId }) => {
      if (profileId !== CHILD.id) return { body: OWN };
      return isLinked ? { body: CHILD } : refused(403, 'PROFILE_NOT_LINKED');
    },
    'GET /v1/account/consents': () => ({
      body: [consent(isLinked ? null : '2026-12-18T05:00:00Z')],
    }),
    'POST /v1/account/consents/consent-1/withdraw': () => {
      isLinked = false;
      return { status: 204 };
    },
  });
  await switchToChild();
  await press('Privacy and consents');
  await press('Withdraw consent for Anya Rao');
  await press('Remove Anya Rao');
  await waitFor(() => expect(useSessionStore.getState().activeProfileId).toBe(OWN.id));
});

describe('the family list', () => {
  it('shows everyone and removes the active member after a confirmation', async () => {
    await open('/profile', {
      'GET /v1/family': [family(member()), family(member()), family()],
      [`DELETE /v1/family/${CHILD.id}`]: { status: 204 },
    });
    await switchToChild();
    await press('Family members');
    await see('Child · 9 years old');
    await see('1 of 6 family members');
    await press('Remove Anya Rao');
    expect(server.to(`/v1/family/${CHILD.id}`)).toEqual([]);
    await press('Yes, remove Anya Rao');
    await see('0 of 6 family members');
    expect(useSessionStore.getState().activeProfileId).toBe(OWN.id);
    expect(useSessionStore.getState().activeMember).toBeNull();
  });

  it('does not offer to add a seventh member', async () => {
    const six = Array.from({ length: 6 }, (_, index) => member({ id: `member-${index}` }));
    await open('/family', { 'GET /v1/family': family(...six) });
    await see(/You can add up to 6 family members/);
    expect(await screen.findByRole('button', { name: 'Add a family member' })).toBeDisabled();
  });
});

describe('adding a family member', () => {
  it('needs the confirmation of the guardian for a child', async () => {
    await open('/family', { ...adding(YOU), [`POST ${APPROVE}`]: DONE });
    await press('Add a family member');
    await enterPerson(CHILD_BIRTH, 'Child');
    await press('Continue');
    await see('Only a parent or legal guardian can add a child.');
    expect(server.to(REQUESTS)).toEqual([]);

    await press(/I am the parent or legal guardian of Anya Rao/, 'checkbox');
    await press('Continue');
    await see(/The code is on your own phone/);
    expect(server.to(REQUESTS)[0]?.body).toEqual({
      fullName: 'Anya Rao',
      dateOfBirth: CHILD.dateOfBirth,
      gender: 'female',
      relationship: 'child',
      guardianConsentVersion: '1.0',
    });
    await type('6-digit code', '123456');
    await press('Add to my family');
    await see('1 of 6 family members');
    expect(server.to(APPROVE)[0]?.body).toEqual({ code: '123456' });
  });

  it('asks an adult with their own number for the code', async () => {
    await open('/add-family-member', { ...adding(OWNER), [`POST ${APPROVE}`]: DONE });
    await enterPerson('01/01/1960', 'Parent');
    expect(screen.queryByRole('checkbox')).toBeNull();
    await type('Their mobile number (optional)', '9123456789');
    await press('Continue');
    await see(/The owner of this number must agree/);
    await see(/Giving you this code means that they agree/);
    expect(server.to(REQUESTS)[0]?.body).toMatchObject({ mobile: '+919123456789' });
    expect(server.to(REQUESTS)[0]?.body).not.toHaveProperty('guardianConsentVersion');
  });

  it('collects two codes one after the other when someone else owns the number', async () => {
    await open('/family', {
      ...adding(YOU),
      [`POST ${APPROVE}`]: [{ body: { nextApproval: OWNER, member: null } }, DONE],
    });
    await press('Add a family member');
    await enterPerson(CHILD_BIRTH, 'Child');
    await press(/I am the parent or legal guardian/, 'checkbox');
    await press('Continue');
    await type('6-digit code', '111111');
    await press('Add to my family');
    await see(/must now agree that you see the records of Anya Rao/);
    expect(server.to(SEND)).toHaveLength(1);
    await press('Send the code');
    await see(/The owner of this number must agree/);
    expect(server.to(SEND)).toHaveLength(2);
    await type('6-digit code', '222222');
    await press('Add to my family');
    await see('1 of 6 family members');
    expect(server.to(APPROVE).map(({ body }) => body)).toEqual([
      { code: '111111' },
      { code: '222222' },
    ]);
  });

  it('tries again without a code when the hospital system was down', async () => {
    await open('/family', {
      ...adding(YOU),
      [`POST ${APPROVE}`]: [refused(503, 'HOSPITAL_UNAVAILABLE'), DONE],
    });
    await press('Add a family member');
    await enterPerson('01/01/1960', 'Parent');
    await press('Continue');
    await type('6-digit code', '123456');
    await press('Add to my family');
    await press('Try again');
    await see('1 of 6 family members');
    expect(server.to(APPROVE).map(({ body }) => body)).toEqual([{ code: '123456' }, {}]);
  });

  it('goes back to the details, still filled in, when the request cannot succeed', async () => {
    await open('/add-family-member', {
      ...adding(YOU),
      [`POST ${APPROVE}`]: refused(409, 'MEMBER_HAS_MOBILE'),
    });
    await enterPerson('01/01/1960', 'Parent');
    await press('Continue');
    await type('6-digit code', '123456');
    await press('Add to my family');
    await see(/This person has their own mobile number/);
    await waitFor(() => expect(screen.getByLabelText('Full name')).toHaveProp('value', 'Anya Rao'));
  });
});
