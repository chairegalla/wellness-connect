import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import { SignJWT, decodeJwt } from 'jose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditModule } from '../audit/audit.module.js';
import { configureApp } from '../configure-app.js';
import { DatabaseModule } from '../database/database.module.js';
import { PrismaService } from '../database/prisma.service.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import { MockHisPatientAdapter } from '../integrations/mock/mock-his-patient.adapter.js';
import { MockOtpAdapter } from '../integrations/mock/mock-otp.adapter.js';
import { PortError } from '../integrations/ports/common.js';
import { HisPatientPort } from '../integrations/ports/his-patient.port.js';
import { RedisModule } from '../redis/redis.module.js';
import { RedisService } from '../redis/redis.service.js';
import { AuthModule } from './auth.module.js';

const PRISMA_CLI = createRequire(import.meta.url).resolve('prisma/build/index.js');
const JWT_SECRET = 'test-jwt-secret-that-is-long-enough';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Matches the hospital record of Lakshmi in the mock data. */
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
/** A different person in every test, as the mock hospital system keeps its patients between tests. */
let newPatient: { mobile: string; dateOfBirth: string };
const PHONE = { deviceId: 'device-phone', deviceModel: 'Pixel 9', platform: 'ANDROID' };
const TABLET = { deviceId: 'device-tablet', deviceModel: 'Galaxy Tab', platform: 'ANDROID' };

describe('registration, sign-in and sessions', () => {
  let containers: [StartedPostgreSqlContainer, StartedRedisContainer];
  let app: INestApplication;
  let prisma: PrismaService;
  let sms: MockOtpAdapter;
  let his: HisPatientPort;

  beforeAll(async () => {
    containers = await Promise.all([
      new PostgreSqlContainer('postgres:17-alpine').start(),
      new RedisContainer('redis:8-alpine').start(),
    ]);
    vi.stubEnv('DATABASE_URL', containers[0].getConnectionUri());
    vi.stubEnv('REDIS_URL', containers[1].getConnectionUrl());
    vi.stubEnv('OTP_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', JWT_SECRET);
    vi.stubEnv('MAIN_BRANCH_ID', 'BR-AMP');
    execFileSync(process.execPath, [PRISMA_CLI, 'migrate', 'deploy'], { stdio: 'pipe' });
    const moduleRef = await Test.createTestingModule({
      imports: [
        DatabaseModule,
        RedisModule,
        AuditModule,
        IntegrationsModule.forRoot({}),
        AuthModule,
      ],
    })
      // The adapter without its tracing wrapper, so that tests can make its methods fail.
      .overrideProvider(HisPatientPort)
      .useFactory({ factory: (adapter) => adapter, inject: [MockHisPatientAdapter] })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    sms = app.get(MockOtpAdapter);
    his = app.get(HisPatientPort);
  }, 180_000);

  afterAll(async () => {
    await app?.close();
    await Promise.all(containers?.map((container) => container.stop()) ?? []);
    vi.unstubAllEnvs();
  });

  let patientCount = 0;
  beforeEach(async () => {
    patientCount += 1;
    const mobile = `+9191111${String(patientCount).padStart(5, '0')}`;
    newPatient = { mobile, dateOfBirth: '1990-01-15' };
    vi.restoreAllMocks();
    await prisma.account.deleteMany();
    await prisma.profile.deleteMany();
    await app.get(RedisService).flushdb();
  });

  const post = (path: string, body: object = {}) =>
    request(app.getHttpServer()).post(`/v1/auth/${path}`).send(body);
  const signOut = (accessToken: string) =>
    post('sign-out').set('Authorization', `Bearer ${accessToken}`);
  const refresh = (refreshToken: string) => post('refresh', { refreshToken });

  async function verifyMobile(mobile: string): Promise<string> {
    await post('otp/request', { mobile, purpose: 'sign-in' }).expect(202);
    const { code } = sms.sent.at(-1)!;
    const response = await post('otp/verify', { mobile, purpose: 'sign-in', code }).expect(200);
    return response.body.verificationToken;
  }

  const details = (person: { dateOfBirth: string }, verificationToken: string) => ({
    verificationToken,
    fullName: 'Asha Kumari',
    dateOfBirth: person.dateOfBirth,
    gender: 'female',
    acceptedTermsVersion: '1.0',
    acceptedPrivacyVersion: '1.0',
    device: PHONE,
  });

  async function register(person = newPatient) {
    const token = await verifyMobile(person.mobile);
    return (await post('register', details(person, token)).expect(201)).body;
  }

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
          .setProtectedHeader({ alg: 'HS256' })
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
});
