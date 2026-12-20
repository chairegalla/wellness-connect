import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import { PortError } from '../integrations/ports/common.js';
import { HisPatientPort } from '../integrations/ports/his-patient.port.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { RedisService } from '../redis/redis.service.js';
import { TestApi } from '../testing/test-api.js';
import { FamilyModule } from './family.module.js';

// People the mock hospital knows. Aarav's record has Lakshmi's number.
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
const AARAV = {
  fullName: 'Aarav Rao',
  dateOfBirth: '2015-06-20',
  gender: 'male',
  relationship: 'child',
  guardianConsentVersion: '1.0',
};
const VENKAT_AS_SPOUSE = {
  fullName: 'Venkat Rao',
  dateOfBirth: VENKAT.dateOfBirth,
  gender: 'male',
  relationship: 'spouse',
  mobile: VENKAT.mobile,
};
const UNKNOWN_ID = '01a00000-0000-7000-8000-000000000000';

type User = { accessToken: string; accountId: string; profile: { id: string } };

describe('family members', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let hospital: HisPatientPort;
  let lakshmi: User;

  beforeAll(async () => {
    api = await TestApi.start([FamilyModule, ProfileModule, PrivacyModule]);
    prisma = api.prisma;
    hospital = api.app.get(HisPatientPort);
  }, 180_000);

  afterAll(() => api?.stop());

  beforeEach(async () => {
    vi.restoreAllMocks();
    await api.reset();
    lakshmi = await api.register(LAKSHMI);
  });

  const start = (person: object, user = lakshmi) =>
    api.call('post', 'family/requests', person, user.accessToken);
  const sendCode = (id: string, user = lakshmi) =>
    api.call('post', `family/requests/${id}/send-code`, {}, user.accessToken);
  const approve = (id: string, code?: string, user = lakshmi) =>
    api.call('post', `family/requests/${id}/approve`, { code }, user.accessToken);
  /** Adds someone, with everyone who is asked entering their code. */
  const add = async (person: object, user = lakshmi) => {
    const { id } = (await start(person, user).expect(201)).body;
    for (;;) {
      await sendCode(id, user).expect(202);
      const { body } = await approve(id, api.lastCode(), user).expect(200);
      if (!body.nextApproval) return body.member;
    }
  };
  /** Gets every approval, and returns the answer to the last one. */
  const addAndFail = async (person: object, user = lakshmi) => {
    const { id } = (await start(person, user).expect(201)).body;
    for (;;) {
      await sendCode(id, user).expect(202);
      const response = await approve(id, api.lastCode(), user);
      if (!response.body.nextApproval) return response;
    }
  };
  const members = async (user = lakshmi) =>
    (await api.call('get', 'family', undefined, user.accessToken).expect(200)).body.members;
  const remove = (profileId: string, user = lakshmi) =>
    api.call('delete', `family/${profileId}`, undefined, user.accessToken);
  const profileOf = (profileId: string | undefined, user = lakshmi) =>
    api.call('get', 'profile', undefined, user.accessToken, profileId);
  const wrong = (code: string) => (code === '000000' ? '111111' : '000000');
  const someone = (number: number) => ({
    fullName: `Parent ${'ABCDEFGH'[number]}`,
    dateOfBirth: `195${number}-01-15`,
    gender: 'female',
    relationship: 'parent',
  });

  describe('a child', () => {
    it('is added after the account holder confirms, with their own hospital record', async () => {
      const { body } = await start(AARAV).expect(201);
      expect(body).toEqual({
        id: expect.any(String),
        expiresInSeconds: 600,
        nextApproval: { approver: 'you', mobile: LAKSHMI.mobile },
      });
      await sendCode(body.id).expect(202);
      expect(api.codes.at(-1)).toMatchObject({ mobile: LAKSHMI.mobile, purpose: 'family-confirm' });
      await expect(members()).resolves.toEqual([]);

      const added = await approve(body.id, api.lastCode()).expect(200);

      expect(added.body).toEqual({
        nextApproval: null,
        member: {
          id: expect.any(String),
          hisPatientId: PATIENT.aarav,
          fullName: 'Aarav Rao',
          dateOfBirth: '2015-06-20',
          gender: 'male',
          relationship: 'child',
          linkedAt: expect.any(String),
          isShared: false,
          adultConsent: null,
        },
      });
      await expect(members()).resolves.toEqual([added.body.member]);
      const consents = await prisma.consent.findMany({ where: { type: 'GUARDIAN' } });
      expect(consents).toMatchObject([
        { accountId: lakshmi.accountId, profileId: added.body.member.id, textVersion: '1.0' },
      ]);
    });

    it('needs the consent of a guardian', async () => {
      for (const guardianConsentVersion of [undefined, '0.9']) {
        const { body } = await start({ ...AARAV, guardianConsentVersion }).expect(400);
        expect(body).toMatchObject({
          code: 'CONSENT_REQUIRED',
          currentVersions: { guardian: '1.0' },
        });
      }
    });

    it('is not created before the guardian has entered the code', async () => {
      const profiles = await prisma.profile.count();
      const { id } = (await start(AARAV).expect(201)).body;
      await sendCode(id).expect(202);

      await approve(id).expect(400);
      await approve(id, wrong(api.lastCode())).expect(400);

      await expect(prisma.profile.count()).resolves.toBe(profiles);
      await expect(prisma.consent.count({ where: { type: 'GUARDIAN' } })).resolves.toBe(0);
      await approve(id, api.lastCode()).expect(200);
      await expect(prisma.profile.count()).resolves.toBe(profiles + 1);
    });

    it('can be linked by the second parent, once the owner of the number approves too', async () => {
      const venkat = await api.register(VENKAT);
      const first = await add(AARAV);
      const { body } = await start({ ...AARAV, mobile: LAKSHMI.mobile }, venkat).expect(201);
      const { id } = body;
      expect(body.nextApproval).toEqual({ approver: 'you', mobile: VENKAT.mobile });
      await sendCode(id, venkat).expect(202);
      const confirmed = await approve(id, api.lastCode(), venkat).expect(200);
      expect(confirmed.body).toEqual({
        nextApproval: { approver: 'number-owner', mobile: LAKSHMI.mobile },
        member: null,
      });
      await expect(members(venkat)).resolves.toEqual([]);
      await sendCode(id, venkat).expect(202);
      expect(api.codes.at(-1)).toMatchObject({ mobile: LAKSHMI.mobile, purpose: 'family-link' });

      const linked = await approve(id, api.lastCode(), venkat).expect(200);

      expect(linked.body.member.id).toBe(first.id);
      await remove(first.id).expect(204);
      await expect(members()).resolves.toEqual([]);
      await profileOf(first.id, venkat).expect(200);
      // A parent's number is not saved as the child's own.
      await expect(prisma.profile.findUnique({ where: { id: first.id } })).resolves.toMatchObject({
        mobile: null,
      });
    });

    it('gets a new record when the hospital has none, also as a twin of a linked child', async () => {
      const twin = { ...AARAV, dateOfBirth: '2019-02-03' };
      const first = await add({ ...twin, fullName: 'Arjun Rao' });
      const second = await add({ ...twin, fullName: 'Ananya Rao', branchId: 'BR-NZB' });

      expect(second.hisPatientId).not.toBe(first.hisPatientId);
      await expect(hospital.getPatient(second.hisPatientId)).resolves.toMatchObject({
        fullName: 'Ananya Rao',
        mobile: LAKSHMI.mobile,
        registeredBranchId: 'BR-NZB',
      });
    });

    it('is left to the hospital when a record has another name', async () => {
      const response = await addAndFail({ ...AARAV, fullName: 'Vihaan Rao' });

      expect(response.status).toBe(409);
      expect(response.body.code).toBe('RECORD_NEEDS_REVIEW');
      await expect(members()).resolves.toEqual([]);
    });
  });

  describe('an adult with their own number', () => {
    it('is linked to their existing record after entering the code sent to them', async () => {
      const { body } = await start(VENKAT_AS_SPOUSE).expect(201);
      expect(body.nextApproval).toEqual({ approver: 'number-owner', mobile: VENKAT.mobile });
      await sendCode(body.id).expect(202);
      expect(api.codes.at(-1)).toMatchObject({ mobile: VENKAT.mobile, purpose: 'family-link' });
      await approve(body.id, wrong(api.lastCode())).expect(400);
      await expect(members()).resolves.toEqual([]);

      const { member } = (await approve(body.id, api.lastCode()).expect(200)).body;

      expect(member).toMatchObject({ hisPatientId: PATIENT.venkat, relationship: 'spouse' });
      await expect(
        prisma.consent.findFirstOrThrow({ where: { type: 'FAMILY_LINK' } }),
      ).resolves.toMatchObject({ accountId: lakshmi.accountId, profileId: member.id });
    });

    it('is not linked without a code, with a sign-in code, or after 10 minutes', async () => {
      const { id } = (await start(VENKAT_AS_SPOUSE).expect(201)).body;
      await approve(id).expect(400);
      await api.call('post', 'auth/otp/request', { mobile: VENKAT.mobile, purpose: 'sign-in' });
      await approve(id, api.lastCode()).expect(400);
      await sendCode(id).expect(202);
      const redis = api.app.get(RedisService);
      const key = `family:request:${lakshmi.accountId}:${id}`;
      expect(await redis.ttl(key)).toBeGreaterThan(590);
      await redis.del(key);

      const late = await approve(id, api.lastCode()).expect(404);

      expect(late.body.code).toBe('FAMILY_REQUEST_EXPIRED');
      await expect(members()).resolves.toEqual([]);
    });

    it('cannot be added as someone without a number once they use the app', async () => {
      // As if his record were kept under her number, which is common in a family.
      await api.register(VENKAT);
      await prisma.profile.updateMany({
        where: { hisPatientId: PATIENT.venkat },
        data: { mobile: LAKSHMI.mobile },
      });

      const response = await addAndFail({ ...VENKAT_AS_SPOUSE, mobile: undefined });

      expect(response.status).toBe(409);
      expect(response.body.code).toBe('MEMBER_HAS_MOBILE');
    });

    it('stays linked after registering an account of their own', async () => {
      const member = await add(VENKAT_AS_SPOUSE);
      const venkat = await api.register(VENKAT);

      expect(venkat.profile.id).toBe(member.id);
      await profileOf(member.id).expect(200);
    });
  });

  it('lets the account holder add an adult who has no number', async () => {
    const member = await add(someone(2));

    await expect(prisma.profile.findUnique({ where: { id: member.id } })).resolves.toMatchObject({
      mobile: null,
    });
  });

  it('can finish without another code when the hospital system was down', async () => {
    const { id } = (await start(AARAV).expect(201)).body;
    await sendCode(id).expect(202);
    const find = vi.spyOn(hospital, 'findByMobileAndDateOfBirth');
    find.mockRejectedValueOnce(new PortError('UNAVAILABLE', 'no answer'));
    await approve(id, api.lastCode()).expect(503);

    const { body } = await approve(id).expect(200);

    expect(body.member.hisPatientId).toBe(PATIENT.aarav);
    await approve(id).expect(404);
  });

  it('does not add the same person, or the account holder, twice', async () => {
    await add(AARAV);
    const again = await addAndFail(AARAV);
    expect(again.body.code).toBe('ALREADY_LINKED');

    const self = { ...someone(1), fullName: 'Lakshmi Rao', dateOfBirth: LAKSHMI.dateOfBirth };
    expect((await addAndFail(self)).body.code).toBe('ALREADY_LINKED');
  });

  it('stops at 6 family members, also when two are added at the same moment', async () => {
    for (let number = 0; number < 5; number += 1) {
      await api.forgetCodeLimits();
      await add(someone(number));
    }
    await api.forgetCodeLimits();
    const requests: { id: string; code: string }[] = [];
    for (const number of [5, 6]) {
      const { id } = (await start(someone(number)).expect(201)).body;
      requests.push({ id, code: '' });
    }
    // Each new code replaces the last, so both are approved before either one is finished.
    const find = vi.spyOn(hospital, 'findByMobileAndDateOfBirth');
    for (const request of requests) {
      await sendCode(request.id).expect(202);
      find.mockRejectedValueOnce(new PortError('UNAVAILABLE', 'no answer'));
      await approve(request.id, api.lastCode()).expect(503);
    }

    const results = await Promise.all(requests.map(({ id }) => approve(id)));

    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    await expect(members()).resolves.toHaveLength(6);
    const { body } = await start(someone(7)).expect(409);
    expect(body).toMatchObject({ code: 'FAMILY_LIMIT_REACHED', limit: 6 });

    await remove((await members())[0].id).expect(204);
    await start(someone(7)).expect(201);
  });

  it.each([
    ['a birth date in the future', { dateOfBirth: '2999-01-01' }, 'dateOfBirth'],
    ['a number from abroad', { mobile: '+14155550100' }, 'mobile'],
    ['the relationship "self"', { relationship: 'self' }, 'relationship'],
    ['a name without letters', { fullName: '123' }, 'fullName'],
  ])('refuses %s', async (_label, change, field) => {
    const { body } = await start({ ...AARAV, ...change }).expect(400);
    expect(body.fields).toEqual([field]);
  });

  it('refuses a branch that does not exist', async () => {
    const { body } = await start({ ...AARAV, branchId: 'BR-NONE' }).expect(400);
    expect(body.code).toBe('BRANCH_NOT_FOUND');
  });

  describe('removing', () => {
    it('ends the access at once, and withdraws the consent', async () => {
      const { id } = await add(AARAV);
      await profileOf(id).expect(200);

      await remove(id).expect(204);

      await profileOf(id).expect(403);
      await remove(id).expect(404);
      await expect(
        prisma.consent.count({ where: { profileId: id, withdrawnAt: null } }),
      ).resolves.toBe(0);
      await expect(hospital.getPatient(PATIENT.aarav)).resolves.not.toBeNull();
      const audited = await prisma.auditLog.findMany({ where: { profileId: id } });
      expect(audited.map(({ action }) => action)).toEqual(['family.added', 'family.removed']);
      expect((await add(AARAV)).id).toBe(id);
    });

    it('also follows from withdrawing the consent', async () => {
      const { id } = await add(AARAV);
      const consents = await api.call('get', 'account/consents', undefined, lakshmi.accessToken);
      const ofType = (type: string) =>
        consents.body.find((consent: { type: string }) => consent.type === type).id;
      const withdraw = (consentId: string, user = lakshmi) =>
        api.call('post', `account/consents/${consentId}/withdraw`, {}, user.accessToken);
      const venkat = await api.register(VENKAT);
      await withdraw(ofType('GUARDIAN'), venkat).expect(404);
      await withdraw(ofType('TERMS_OF_USE')).expect(404);
      await profileOf(id).expect(200);

      await withdraw(ofType('GUARDIAN')).expect(204);

      await profileOf(id).expect(403);
      await expect(members()).resolves.toEqual([]);
      await withdraw(ofType('GUARDIAN')).expect(404);
    });

    it('is refused for the account holder and for members of another account', async () => {
      const { id } = await add(AARAV);
      const venkat = await api.register(VENKAT);

      await remove(id, venkat).expect(404);
      await remove(lakshmi.profile.id).expect(404);
      await remove('not-an-id').expect(404);
      await expect(members()).resolves.toHaveLength(1);
    });
  });

  describe('the X-Profile-Id check', () => {
    it('opens only the profiles of the account, with the same refusal for the rest', async () => {
      const child = await add(AARAV);
      const venkat = await api.register(VENKAT);
      await profileOf(lakshmi.profile.id).expect(200);
      const { body } = await profileOf(child.id).expect(200);
      expect(body.fullName).toBe('Aarav Rao');

      const refusals = [
        await profileOf(child.id, venkat),
        await profileOf(lakshmi.profile.id, venkat),
        await profileOf(UNKNOWN_ID, venkat),
        await profileOf('not-an-id', venkat),
      ];

      for (const refusal of refusals) {
        expect(refusal.status).toBe(403);
        expect(refusal.body).toEqual(refusals[0]!.body);
      }
      await api
        .call('patch', 'profile', { bloodGroup: 'O+' }, venkat.accessToken, child.id)
        .expect(403);
      const denied = await prisma.auditLog.findMany({
        where: { actorId: venkat.accountId, action: 'profile.access_denied' },
      });
      expect(denied).toHaveLength(5);
      expect(denied[0]).toMatchObject({ outcome: 'DENIED', entityId: child.id });
    });

    it('never guesses the profile', async () => {
      const { body } = await profileOf(undefined).expect(400);
      expect(body.code).toBe('PROFILE_REQUIRED');
    });

    it('saves changes to the family member, not to the account holder', async () => {
      const child = await add(AARAV);
      const change = { allergies: ['Peanuts'] };
      await api.call('patch', 'profile', change, lakshmi.accessToken, child.id).expect(200);

      expect((await profileOf(child.id)).body.allergies).toEqual(['Peanuts']);
      expect((await profileOf(lakshmi.profile.id)).body.allergies).toEqual([]);
    });
  });

  it('keeps the requests of another account out of reach', async () => {
    const venkat = await api.register(VENKAT);
    const { id } = (await start(AARAV).expect(201)).body;
    await sendCode(id, venkat).expect(404);
    await sendCode(id).expect(202);
    await approve(id, api.lastCode(), venkat).expect(404);
  });
});
