import { randomUUID } from 'node:crypto';
import { stepUpTokenSchema } from '@wellness/contracts';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { FamilyModule } from '../family/family.module.js';
import { RecordsPort, type LabReport } from '../integrations/ports/records.port.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { RecordsModule } from '../records/records.module.js';
import { JWT_SECRET, TestApi } from '../testing/test-api.js';
import { keyIdOf } from './token.service.js';
import { StepUpService } from './step-up.service.js';

const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const PIN = '2580';
const KEY = randomUUID() + randomUUID();
const ANY = '00000000-0000-7000-8000-000000000000';

/** Every action that the security requirements name. */
const SENSITIVE = [
  ['post', 'account/mobile/request-code'],
  ['post', 'account/mobile'],
  ['post', 'account/deletion'],
  ['post', `account/export/${ANY}/request-code`],
  ['post', `account/export/${ANY}/download`],
  ['post', `account/consents/${ANY}/withdraw`],
  ['post', 'family/requests'],
  ['delete', `family/access/${ANY}`],
  ['delete', `family/${ANY}`],
  ['get', 'reports/RPT-S1'],
  ['get', 'reports/RPT-S1/pdf'],
] as const;

describe('asking for the PIN again', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let token: string;
  let profileId: string;
  let accountId: string;

  beforeAll(async () => {
    api = await TestApi.start([FamilyModule, PrivacyModule, ProfileModule, RecordsModule]);
    prisma = api.prisma;
    const { reports } = api.app.get(RecordsPort) as unknown as { reports: Map<string, LabReport> };
    const now = new Date().toISOString();
    reports.set('RPT-S1', {
      ...reports.get('RPT-1003')!,
      reportId: 'RPT-S1',
      category: 'histopathology',
      status: 'final',
      releasedToPatient: true,
      releasedAt: now,
    } as LabReport);
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    const body = await api.register(LAKSHMI);
    token = body.accessToken;
    accountId = body.accountId;
    profileId = body.profile.id;
    api.forgetIdentity(token);
  });
  afterAll(() => api?.stop());

  const send = (method: 'get' | 'post' | 'delete', path: string, stepUp?: string) => {
    const call = api.call(method, path, undefined, token, profileId);
    return stepUp === undefined ? call : call.set('X-Step-Up', stepUp);
  };
  const setUp = (pin = PIN, key = KEY) =>
    api.call('post', 'auth/step-up/setup', { pin, key }, token);
  const confirm = (proof: object) => api.call('post', 'auth/step-up', proof, token);
  const passFor = async (proof: object) =>
    stepUpTokenSchema.parse((await confirm(proof).expect(200)).body).token;

  it.each(SENSITIVE)('%s %s needs a fresh check', async (method, path) => {
    const session = await prisma.session.findFirstOrThrow();
    const expired = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: 'HS256', kid: keyIdOf(JWT_SECRET) })
      .setSubject(accountId)
      .setIssuer('wellness-connect')
      .setAudience('wellness-step-up')
      .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
      .sign(new TextEncoder().encode(JWT_SECRET));
    const stepUp = api.app.get(StepUpService);
    const ofAnotherSession = await stepUp.issue({ accountId, sessionId: ANY });

    // Nothing, rubbish, an access token, one that is too old, and one of another phone.
    for (const pass of [undefined, 'x', token, expired, ofAnotherSession]) {
      const { status, body } = await send(method, path, pass);
      expect(status).toBe(403);
      expect(body.code).toBe('STEP_UP_REQUIRED');
    }

    await setUp().expect(204);
    const { body } = await send(method, path, await passFor({ pin: PIN }));
    expect(body.code).not.toBe('STEP_UP_REQUIRED');
  });

  it('does not ask for other reports, and lists the sensitive one', async () => {
    await send('get', 'reports/RPT-1003').expect(200);
    const { body } = await send('get', 'reports').expect(200);
    expect(body).toContainEqual(expect.objectContaining({ reportId: 'RPT-S1', needsUnlock: true }));
  });

  it('gives a pass for the key after a fingerprint, but for no other key', async () => {
    await setUp().expect(204);
    await send('post', 'account/deletion', await passFor({ key: KEY })).expect(202);
  });

  it('refuses another key', async () => {
    await setUp().expect(204);
    const { body } = await confirm({ key: randomUUID() + randomUUID() }).expect(409);
    expect(body.code).toBe('STEP_UP_NOT_SET');
  });

  it('never takes a pass for an access token', async () => {
    await setUp().expect(204);
    const pass = await passFor({ pin: PIN });
    await api.call('get', 'account/devices', undefined, pass).expect(401);
  });

  it('counts wrong PINs, starts again after a right one, and ends the session at the fifth', async () => {
    await setUp().expect(204);
    const wrong = async () => (await confirm({ pin: '1111' }).expect(403)).body;
    expect(await wrong()).toMatchObject({ code: 'WRONG_PIN', attemptsRemaining: 4 });
    expect(await wrong()).toMatchObject({ attemptsRemaining: 3 });
    await passFor({ pin: PIN });

    for (const attemptsRemaining of [4, 3, 2, 1]) {
      expect(await wrong()).toMatchObject({ attemptsRemaining });
    }
    expect((await confirm({ pin: '1111' }).expect(401)).body.code).toBe('SESSION_ENDED');
    await confirm({ pin: PIN }).expect(401);
    const where = { action: 'session.too_many_wrong_pins', actorId: accountId };
    expect(await prisma.auditLog.count({ where })).toBe(1);
  });

  it('checks no more than five PINs that are sent at once', async () => {
    await setUp().expect(204);
    const tries = Array.from({ length: 12 }, (_, i) => confirm({ pin: `${1000 + i}` }));
    const statuses = (await Promise.all(tries)).map(({ status }) => status);

    expect(statuses.filter((status) => status === 403).length).toBeLessThanOrEqual(4);
    await confirm({ pin: PIN }).expect(401);
  });

  it('takes a new PIN only right after signing in', async () => {
    await setUp('1111').expect(204);
    await setUp().expect(204);
    await passFor({ pin: PIN });

    await prisma.session.updateMany({ data: { createdAt: new Date(Date.now() - 16 * 60_000) } });
    const { body } = await setUp('1111').expect(409);
    expect(body.code).toBe('STEP_UP_NOT_SET');
    await passFor({ pin: PIN });
  });

  it('keeps neither the PIN nor the key', async () => {
    expect((await confirm({ pin: PIN }).expect(409)).body.code).toBe('STEP_UP_NOT_SET');
    await setUp().expect(204);

    const saved = JSON.stringify(await prisma.session.findFirstOrThrow());
    expect(saved).not.toContain(KEY);
    expect(saved).not.toContain(`"${PIN}"`);
  });
});
