import { deviceListSchema } from '@wellness/contracts';
import { SignJWT, decodeJwt } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import { PortError } from '../integrations/ports/common.js';
import { HisPatientPort } from '../integrations/ports/his-patient.port.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import { JWT_SECRET, PHONE, TestApi, registration } from '../testing/test-api.js';
import { keyIdOf } from './token.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Matches the hospital record of Lakshmi in the mock data. */
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
/** A different person in every test, as the mock hospital system keeps its patients between tests. */
let newPatient: { mobile: string; dateOfBirth: string };
const TABLET = { deviceId: 'device-tablet', deviceModel: 'Galaxy Tab', platform: 'ANDROID' };

describe('registration, sign-in and sessions', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let his: HisPatientPort;

  beforeAll(async () => {
    api = await TestApi.start();
    prisma = api.prisma;
    his = api.app.get(HisPatientPort);
  }, 180_000);

  afterAll(() => api?.stop());

  let patientCount = 0;
  beforeEach(async () => {
    patientCount += 1;
    const mobile = `+9191111${String(patientCount).padStart(5, '0')}`;
    newPatient = { mobile, dateOfBirth: '1990-01-15' };
    vi.restoreAllMocks();
    await api.reset();
  });

  const post = (path: string, body: object = {}) => api.call('post', `auth/${path}`, body);
  const signOut = (accessToken: string) => api.call('post', 'auth/sign-out', {}, accessToken);
  const refresh = (refreshToken: string) => post('refresh', { refreshToken });
  const verifyMobile = (mobile: string) => api.verifyMobile(mobile);
  const details = registration;
  const register = (person = newPatient) => api.register(person);

  async function signIn(device = PHONE, mobile = newPatient.mobile) {
    const verificationToken = await verifyMobile(mobile);
    return (await post('sign-in', { verificationToken, device }).expect(200)).body;
  }

  describe('registration', () => {
    it('creates the account, hospital record, consents and session for a new patient', async () => {
      const body = await register();

      expect(body).toMatchObject({
        linkedToExistingRecord: false,
        accessTokenExpiresInSeconds: 900,
        profile: { fullName: 'Asha Kumari', hisPatientId: expect.stringMatching(/^MRN-/) },
      });
      await expect(his.getPatient(body.profile.hisPatientId)).resolves.toMatchObject({
        mobile: newPatient.mobile,
        registeredBranchId: 'BR-AMP',
      });
      const account = await prisma.account.findUniqueOrThrow({
        where: { id: body.accountId },
        include: { consents: true, profileLinks: true, sessions: true },
      });
      expect(account.consents.map(({ type, textVersion }) => [type, textVersion]).sort()).toEqual([
        ['PRIVACY_POLICY', '1.0'],
        ['TERMS_OF_USE', '1.0'],
      ]);
      expect(account.consents[0]!.grantedAt).toBeInstanceOf(Date);
      expect(account.profileLinks).toMatchObject([
        { profileId: body.profile.id, relationship: 'SELF' },
      ]);
      expect(account.sessions).toMatchObject([PHONE]);
      const actions = await prisma.auditLog.findMany({ where: { actorId: body.accountId } });
      expect(actions.map(({ action }) => action)).toEqual([
        'account.registered',
        'session.started',
      ]);
      await signOut(body.accessToken).expect(204);
    });

    it('registers a new patient at the branch they chose, if it exists', async () => {
      const body = details(newPatient, await verifyMobile(newPatient.mobile));

      const unknown = await post('register', { ...body, branchId: 'BR-NONE' }).expect(400);
      expect(unknown.body.code).toBe('BRANCH_NOT_FOUND');
      const created = await post('register', { ...body, branchId: 'BR-NZB' }).expect(201);
      await expect(his.getPatient(created.body.profile.hisPatientId)).resolves.toMatchObject({
        registeredBranchId: 'BR-NZB',
      });
    });

    it('links an existing hospital record instead of creating another', async () => {
      const create = vi.spyOn(his, 'createPatient');
      const body = await register(LAKSHMI);

      expect(body).toMatchObject({
        linkedToExistingRecord: true,
        profile: { hisPatientId: PATIENT.lakshmi, fullName: 'Lakshmi Prasanna Rao' },
      });
      expect(create).not.toHaveBeenCalled();
    });

    it('reuses the profile when the person is already a family member elsewhere', async () => {
      const profile = await prisma.profile.create({
        data: {
          hisPatientId: PATIENT.lakshmi,
          fullName: 'Lakshmi Rao',
          dateOfBirth: new Date(LAKSHMI.dateOfBirth),
          gender: 'FEMALE',
          allergies: ['Penicillin'],
        },
      });
      const body = await register(LAKSHMI);

      expect(body.profile.id).toBe(profile.id);
      const saved = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
      expect(saved.allergies).toEqual(['Penicillin']);
    });

    it('asks the hospital to decide when two records match', async () => {
      const person = { mobile: '+919000000021', dateOfBirth: '1978-07-30' };
      const token = await verifyMobile(person.mobile);
      const response = await post('register', details(person, token)).expect(409);

      expect(response.body.code).toBe('RECORD_NEEDS_REVIEW');
      expect(response.text).not.toMatch(/Meenakshi|MRN-/);
      await expect(prisma.account.count()).resolves.toBe(0);
    });

    it('does not create an account without both consents, then lets the patient accept', async () => {
      const token = await verifyMobile(newPatient.mobile);
      const body = details(newPatient, token);

      for (const missing of [
        { acceptedTermsVersion: undefined },
        { acceptedPrivacyVersion: undefined },
        { acceptedPrivacyVersion: '0.9' },
      ]) {
        const response = await post('register', { ...body, ...missing }).expect(400);
        expect(response.body).toMatchObject({
          code: 'CONSENT_REQUIRED',
          currentVersions: { terms: '1.0', privacy: '1.0' },
        });
      }
      await expect(prisma.account.count()).resolves.toBe(0);
      await post('register', body).expect(201);
    });

    it('records the optional promotions consent only when it is given', async () => {
      const token = await verifyMobile(newPatient.mobile);
      await post('register', { ...details(newPatient, token), acceptsPromotions: true });

      await expect(prisma.consent.count({ where: { type: 'PROMOTIONS' } })).resolves.toBe(1);
    });

    it('keeps the verification when the hospital system is down, so a retry works', async () => {
      const token = await verifyMobile(newPatient.mobile);
      vi.spyOn(his, 'findByMobileAndDateOfBirth').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'timed out'),
      );
      const response = await post('register', details(newPatient, token)).expect(503);

      expect(response.body.code).toBe('HOSPITAL_UNAVAILABLE');
      await post('register', details(newPatient, token)).expect(201);
      await post('register', details(newPatient, token)).expect(400);
    });

    it('refuses a second account for the same number', async () => {
      await register();
      const token = await verifyMobile(newPatient.mobile);

      const response = await post('register', details(newPatient, token)).expect(409);
      expect(response.body.code).toBe('ACCOUNT_EXISTS');
    });

    it('creates one account when the same request arrives twice at once', async () => {
      const token = await verifyMobile(newPatient.mobile);
      const send = () => post('register', details(newPatient, token));
      const responses = await Promise.all([send(), send()]);

      expect(responses.filter(({ status }) => status === 201)).toHaveLength(1);
      await expect(prisma.account.count()).resolves.toBe(1);
    });

    it.each([
      ['a child', new Date(Date.now() - 10 * 365 * DAY_MS).toISOString().slice(0, 10)],
      ['a future date', '2999-01-01'],
      ['a date that does not exist', '1990-02-30'],
    ])('refuses %s as a date of birth', async (_label, dateOfBirth) => {
      const response = await post('register', details({ dateOfBirth }, 'any')).expect(400);

      expect(response.body).toMatchObject({ code: 'INVALID_REQUEST', fields: ['dateOfBirth'] });
    });
  });

  describe('sign-in', () => {
    it('signs in a registered patient', async () => {
      const registered = await register();
      const body = await signIn(TABLET);

      expect(body).toMatchObject({
        accountId: registered.accountId,
        profile: registered.profile,
      });
      expect(decodeJwt(body.accessToken)).toMatchObject({ sub: registered.accountId });
    });

    it('offers registration to an unknown number, without a second OTP', async () => {
      const token = await verifyMobile(newPatient.mobile);
      const response = await post('sign-in', { verificationToken: token, device: PHONE });

      expect(response.status).toBe(404);
      expect(response.body.code).toBe('ACCOUNT_NOT_FOUND');
      await post('register', details(newPatient, token)).expect(201);
    });

    it('refuses a verification token that was made up', async () => {
      const response = await post('sign-in', { verificationToken: 'nope', device: PHONE });

      expect(response.status).toBe(400);
      expect(response.body.code).toBe('VERIFICATION_EXPIRED');
    });

    it('replaces the earlier session on the same device only', async () => {
      const first = await register();
      const tablet = await signIn(TABLET);
      await signIn(PHONE);

      await refresh(first.refreshToken).expect(401);
      await refresh(tablet.refreshToken).expect(200);
    });
  });

  describe('sessions', () => {
    it('gives new tokens for a refresh token and moves the expiry to 30 days from now', async () => {
      const body = await register();
      await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() + DAY_MS) } });

      const next = (await refresh(body.refreshToken).expect(200)).body;
      expect(next.refreshToken).not.toBe(body.refreshToken);
      const session = await prisma.session.findFirstOrThrow();
      const days = (session.expiresAt.getTime() - Date.now()) / DAY_MS;
      expect(days).toBeGreaterThan(29.9);
      expect(days).toBeLessThanOrEqual(30);
      await refresh(next.refreshToken).expect(200);
    });

    it('ends a session that was not used for 30 days', async () => {
      const body = await register();
      await prisma.session.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });

      const response = await refresh(body.refreshToken).expect(401);
      expect(response.body.code).toBe('SESSION_ENDED');
      await signOut(body.accessToken).expect(401);
      await expect(prisma.session.findFirstOrThrow()).resolves.toMatchObject({
        endReason: 'EXPIRED',
      });
    });

    it('stops both tokens at once on sign-out, leaving other devices signed in', async () => {
      const phone = await register();
      const tablet = await signIn(TABLET);
      await signOut(phone.accessToken).expect(204);

      await signOut(phone.accessToken).expect(401);
      await refresh(phone.refreshToken).expect(401);
      await refresh(tablet.refreshToken).expect(200);
    });

    it('ends every session when a used refresh token comes back', async () => {
      const phone = await register();
      const tablet = await signIn(TABLET);
      const next = (await refresh(phone.refreshToken).expect(200)).body;

      await refresh(phone.refreshToken).expect(401);
      await refresh(next.refreshToken).expect(401);
      await refresh(tablet.refreshToken).expect(401);
      await expect(
        prisma.auditLog.count({
          where: { actorId: phone.accountId, action: 'session.token_reused', outcome: 'DENIED' },
        }),
      ).resolves.toBe(1);
    });

    it('stores refresh tokens only as hashes', async () => {
      const body = await register();
      const { tokenHash } = await prisma.refreshToken.findFirstOrThrow();

      expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
      expect(tokenHash).not.toBe(body.refreshToken);
    });

    it('refuses missing, forged and expired access tokens', async () => {
      const { accessToken } = await register();
      const claims = decodeJwt(accessToken);
      const sign = (secret: string, expiresAt: number) =>
        new SignJWT({ ...claims, exp: expiresAt })
          .setProtectedHeader({ alg: 'HS256', kid: keyIdOf(JWT_SECRET) })
          .sign(new TextEncoder().encode(secret));
      const now = Math.floor(Date.now() / 1000);

      await post('sign-out').expect(401);
      await signOut(await sign('another-secret-that-is-long-enough!', now + 60)).expect(401);
      await signOut(await sign(JWT_SECRET, now - 60)).expect(401);
      await signOut(await sign(JWT_SECRET, now + 60)).expect(204);
    });

    it('refuses the session of a disabled account', async () => {
      const body = await register();
      await prisma.account.updateMany({ data: { status: 'DISABLED' } });

      await signOut(body.accessToken).expect(401);
    });
  });

  describe('signed-in devices', () => {
    const WAIT = { timeout: 10_000, interval: 50 };
    const list = async (accessToken: string) =>
      deviceListSchema.parse(
        (await api.call('get', 'account/devices', undefined, accessToken).expect(200)).body,
      ).devices;
    const remove = (accessToken: string, id: string) =>
      api.call('delete', `account/devices/${id}`, undefined, accessToken);
    const textsTo = (mobile: string) => api.texts.filter((text) => text.mobile === mobile);
    const inbox = (accountId: string) => prisma.notification.findMany({ where: { accountId } });

    it('lists them with the last used first, and marks the one that asks', async () => {
      const phone = await register();
      const tablet = await signIn(TABLET);
      await prisma.session.updateMany({
        where: { deviceId: PHONE.deviceId },
        data: { lastActiveAt: new Date(Date.now() - DAY_MS) },
      });

      expect(await list(phone.accessToken)).toMatchObject([
        { model: 'Galaxy Tab', platform: 'android', location: null, isCurrent: false },
        { model: 'Pixel 9', isCurrent: true },
      ]);
      await signOut(tablet.accessToken).expect(204);
      await prisma.session.updateMany({
        where: { deviceId: TABLET.deviceId },
        data: { endedAt: null, expiresAt: new Date() },
      });
      expect(await list(phone.accessToken)).toHaveLength(1);
    });

    it('signs a lost phone out at once, and sends it no more messages', async () => {
      const lost = await register();
      const tablet = await signIn(TABLET);
      const { accountId } = lost;
      await prisma.deviceToken.createMany({
        data: [PHONE, TABLET].map(({ deviceId }) => ({
          accountId,
          deviceId,
          token: `push-${deviceId}`,
          platform: 'ANDROID' as const,
        })),
      });
      const { id } = (await list(tablet.accessToken)).find(({ isCurrent }) => !isCurrent)!;

      await remove(tablet.accessToken, id).expect(204);
      await remove(tablet.accessToken, id).expect(204);

      await api.call('get', 'account/devices', undefined, lost.accessToken).expect(401);
      await refresh(lost.refreshToken).expect(401);
      expect(await list(tablet.accessToken)).toHaveLength(1);
      expect(await prisma.session.findUnique({ where: { id } })).toMatchObject({
        endReason: 'SIGNED_OUT_REMOTELY',
      });
      expect((await prisma.deviceToken.findMany()).map(({ deviceId }) => deviceId)).toEqual([
        TABLET.deviceId,
      ]);
      const where = { action: 'session.signed_out_remotely', entityId: id };
      expect(await prisma.auditLog.count({ where })).toBe(1);
    });

    it('tells the patient about a sign-in on a new device, and only then', async () => {
      const { accountId } = await register();
      await signIn(PHONE);
      expect(await inbox(accountId)).toEqual([]);

      await signIn({ ...TABLET, deviceModel: 'Tab www.evil.example/x  with a very long name' });
      await signIn(TABLET);

      const messages = await inbox(accountId);
      expect(messages).toMatchObject([
        { category: 'ACCOUNT_SECURITY', title: expect.stringContaining('New sign-in') },
      ]);
      expect(messages[0]!.deepLink).toBe('/devices');
      await vi.waitFor(() => expect(textsTo(newPatient.mobile)).toHaveLength(1), WAIT);
      const [text] = textsTo(newPatient.mobile);
      expect(text).toMatchObject({ template: 'new-device' });
      // Nothing in it can be opened as a link, whatever the phone calls itself.
      expect(text!.values).toMatchObject({ device: 'Tab www evil example x with a ' });
    });

    it('tells the patient when a stolen sign-in ended them all', async () => {
      const phone = await register();
      await refresh(phone.refreshToken).expect(200);
      await refresh(phone.refreshToken).expect(401);
      await refresh(phone.refreshToken).expect(401);

      expect(await inbox(phone.accountId)).toMatchObject([
        { title: 'You were signed out on all devices' },
      ]);
      await vi.waitFor(
        () =>
          expect(textsTo(newPatient.mobile)).toMatchObject([{ template: 'signed-out-everywhere' }]),
        WAIT,
      );
    });

    it('signs in even when the alert cannot be sent, and tries the SMS again', async () => {
      await register();
      const send = vi.spyOn(api.app.get(SmsSender), 'send');
      send.mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'));

      await signIn(TABLET);

      await vi.waitFor(() => expect(textsTo(newPatient.mobile)).toHaveLength(1), WAIT);
      expect(send).toHaveBeenCalledTimes(2);
    });
  });
});
