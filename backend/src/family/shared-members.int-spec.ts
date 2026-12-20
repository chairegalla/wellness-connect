import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import type { MockPushAdapter } from '../integrations/mock/mock-push.adapter.js';
import { PortError } from '../integrations/ports/common.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import { ProfileModule } from '../profile/profile.module.js';
import { registration, TestApi } from '../testing/test-api.js';
import { ADULTHOOD_QUEUE, AdulthoodService } from './adulthood.service.js';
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
const AARAVS_NUMBER = '+919000000077';
const DAY_MS = 24 * 60 * 60 * 1000;
// Longer than the first retry of a failed job, which comes after 5 seconds.
const WAIT = { timeout: 20_000, interval: 50 };

type User = { accessToken: string; accountId: string; profile: { id: string } };

describe('family members of 18 and shared ones', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let push: MockPushAdapter;
  let queue: Queue;
  let lakshmi: User;

  beforeAll(async () => {
    api = await TestApi.start([FamilyModule, ProfileModule]);
    prisma = api.prisma;
    push = api.app.get(PushSender);
    queue = api.app.get(getQueueToken(ADULTHOOD_QUEUE));
  }, 180_000);

  afterAll(() => api?.stop());

  beforeEach(async () => {
    vi.restoreAllMocks();
    await api.reset();
    api.texts.length = 0;
    push.sent.length = 0;
    lakshmi = await api.register(LAKSHMI);
    await prisma.deviceToken.create({
      data: {
        accountId: lakshmi.accountId,
        deviceId: 'phone',
        token: 'lakshmis-phone',
        platform: 'ANDROID',
      },
    });
  });

  const request = async (person: object, user = lakshmi) => {
    const { body } = await api
      .call('post', 'family/requests', person, user.accessToken)
      .expect(201);
    for (;;) {
      const path = `family/requests/${body.id}`;
      await api.call('post', `${path}/send-code`, {}, user.accessToken).expect(202);
      const code = api.lastCode();
      const response = await api.call('post', `${path}/approve`, { code }, user.accessToken);
      if (!response.body.nextApproval) return response;
    }
  };
  const add = async (person: object, user = lakshmi) => {
    const response = await request(person, user);
    expect(response.status).toBe(200);
    return response.body.member;
  };
  const members = async (user = lakshmi) =>
    (await api.call('get', 'family', undefined, user.accessToken).expect(200)).body.members;
  const profileOf = (id: string, user = lakshmi) =>
    api.call('get', 'profile', undefined, user.accessToken, id);
  const inbox = async (user = lakshmi) =>
    (
      await prisma.notification.findMany({
        where: { accountId: user.accountId },
        orderBy: { createdAt: 'asc' },
      })
    ).map(({ title }) => title);
  const sendAdultCode = (id: string, mobile?: string, user = lakshmi) =>
    api.call('post', `family/${id}/adult-consent/send-code`, { mobile }, user.accessToken);
  const agree = (id: string, code: string, user = lakshmi) =>
    api.call('post', `family/${id}/adult-consent`, { code }, user.accessToken);

  /** Moves a birthday so that the person turned 18 this many days ago. */
  async function turned18(id: string, daysAgo: number): Promise<string> {
    const date = new Date(Date.now() + 330 * 60_000 - daysAgo * DAY_MS);
    date.setUTCFullYear(date.getUTCFullYear() - 18);
    const dateOfBirth = date.toISOString().slice(0, 10);
    await prisma.profile.update({ where: { id }, data: { dateOfBirth: new Date(dateOfBirth) } });
    return dateOfBirth;
  }
  /** Runs the sweep and the jobs it starts, and waits until they are done. */
  async function sweep() {
    await queue.add('sweep', {});
    await vi.waitFor(async () => {
      const counts = await queue.getJobCounts('waiting', 'active');
      expect(counts).toEqual({ waiting: 0, active: 0 });
      expect((await queue.getCompletedCount()) + (await queue.getDelayedCount())).toBeGreaterThan(
        0,
      );
    }, WAIT);
  }
  const passDeadline = (profileId: string) =>
    prisma.profileLink.updateMany({
      where: { profileId, consentDueAt: { not: null } },
      data: { consentDueAt: new Date(Date.now() - 1000) },
    });

  describe('a child of two accounts', () => {
    it('is shared: the first parent is told, and both see that and the same data', async () => {
      const venkat = await api.register(VENKAT);
      const { id } = await add(AARAV);
      expect((await members())[0].isShared).toBe(false);

      const second = await add({ ...AARAV, mobile: LAKSHMI.mobile }, venkat);

      expect(second).toMatchObject({ id, isShared: true });
      expect((await members())[0].isShared).toBe(true);
      await expect(inbox()).resolves.toEqual(['A family member is now shared']);
      await expect(inbox(venkat)).resolves.toEqual([]);
      expect(push.sent).toMatchObject([
        { deviceToken: 'lakshmis-phone', title: 'A family member is now shared' },
      ]);
      const change = { allergies: ['Peanuts'] };
      await api.call('patch', 'profile', change, lakshmi.accessToken, id).expect(200);
      expect((await profileOf(id, venkat)).body.allergies).toEqual(['Peanuts']);
    });

    it('stays with one parent when the other removes them', async () => {
      const venkat = await api.register(VENKAT);
      const { id } = await add(AARAV);
      await add({ ...AARAV, mobile: LAKSHMI.mobile }, venkat);

      await api.call('delete', `family/${id}`, undefined, venkat.accessToken).expect(204);

      await profileOf(id, venkat).expect(403);
      await profileOf(id).expect(200);
      expect((await members())[0].isShared).toBe(false);
      await expect(
        prisma.consent.count({
          where: { accountId: lakshmi.accountId, type: 'GUARDIAN', withdrawnAt: null },
        }),
      ).resolves.toBe(1);
    });
  });

  describe('who can see my data', () => {
    const accessTo = async (user: User) =>
      (await api.call('get', 'family/access', undefined, user.accessToken).expect(200)).body;
    const revoke = (id: string, user: User) =>
      api.call('delete', `family/access/${id}`, undefined, user.accessToken);

    it('lists the accounts, and ends the access of one at once', async () => {
      const member = await add(VENKAT_AS_SPOUSE);
      const venkat = await api.register(VENKAT);
      const [access, ...others] = await accessTo(venkat);
      expect(others).toEqual([]);
      expect(access).toEqual({
        id: expect.any(String),
        holderName: 'Lakshmi Prasanna Rao',
        relationship: 'spouse',
        since: expect.any(String),
      });

      await revoke(access.id, venkat).expect(204);

      await expect(accessTo(venkat)).resolves.toEqual([]);
      await profileOf(member.id).expect(403);
      await profileOf(member.id, venkat).expect(200);
      await expect(members()).resolves.toEqual([]);
      await expect(inbox()).resolves.toEqual(['Access to a family member has ended']);
      expect(push.sent).toHaveLength(1);
      await expect(
        prisma.consent.count({ where: { type: 'FAMILY_LINK', withdrawnAt: null } }),
      ).resolves.toBe(0);
      await expect(
        prisma.profileLink.findUnique({ where: { id: access.id } }),
      ).resolves.toMatchObject({ endReason: 'REVOKED_BY_MEMBER' });
      await revoke(access.id, venkat).expect(404);
    });

    it('is only about the patient themselves', async () => {
      const venkat = await api.register(VENKAT);
      await add(AARAV);
      await add(VENKAT_AS_SPOUSE);
      const [access] = await accessTo(venkat);
      // Lakshmi manages others, but nobody manages her.
      await expect(accessTo(lakshmi)).resolves.toEqual([]);

      await revoke(access.id, lakshmi).expect(404);
      const own = await prisma.profileLink.findFirstOrThrow({
        where: { accountId: venkat.accountId, relationship: 'SELF' },
      });
      await revoke(own.id, venkat).expect(404);

      await expect(members()).resolves.toHaveLength(2);
    });
  });

  describe('turning 18', () => {
    it('keeps the access of someone without a number, and asks for it once', async () => {
      const { id } = await add(AARAV);
      await turned18(id, -1);
      await sweep();
      await expect(inbox()).resolves.toEqual([]);

      await turned18(id, 0);
      await sweep();
      await sweep();

      await expect(inbox()).resolves.toEqual(['A family member is now 18']);
      expect(push.sent).toHaveLength(1);
      expect((await members())[0].adultConsent).toEqual({ dueAt: null, mobile: null });
      await turned18(id, 200);
      await sweep();
      await profileOf(id).expect(200);
      await sendAdultCode(id).expect(400);
    });

    it('continues after the member enters the code sent to their own number', async () => {
      const { id } = await add(AARAV);
      const born = await turned18(id, 10);
      const dueAt = new Date(
        Date.UTC(
          Number(born.slice(0, 4)) + 18,
          Number(born.slice(5, 7)) - 1,
          Number(born.slice(8)),
        ) +
          90 * DAY_MS -
          330 * 60_000,
      ).toISOString();

      const { body } = await sendAdultCode(id, AARAVS_NUMBER).expect(202);

      expect(body).toEqual({ mobile: AARAVS_NUMBER, expiresInSeconds: 300, dueAt });
      expect(api.codes.at(-1)).toMatchObject({ mobile: AARAVS_NUMBER, purpose: 'family-link' });
      expect((await members())[0].adultConsent).toEqual({ dueAt, mobile: AARAVS_NUMBER });
      // Not the member's own number until they have entered the code.
      expect((await profileOf(id)).body.mobile).toBeNull();
      const code = api.lastCode();
      await agree(id, code === '000000' ? '111111' : '000000').expect(400);
      await agree(id, code).expect(204);

      expect((await profileOf(id)).body.mobile).toBe(AARAVS_NUMBER);
      expect((await members())[0].adultConsent).toBeNull();
      const consents = await prisma.consent.findMany({
        where: { profileId: id },
        orderBy: { grantedAt: 'asc' },
      });
      expect(consents.map(({ type, withdrawnAt }) => [type, withdrawnAt === null])).toEqual([
        ['GUARDIAN', false],
        ['FAMILY_LINK', true],
      ]);
      await sweep();
      await profileOf(id).expect(200);
      await expect(inbox()).resolves.toEqual([]);
      await sendAdultCode(id).expect(409);
    });

    it('ends the access without consent, and invites the member once', async () => {
      const { id } = await add(AARAV);
      await turned18(id, 10);
      await sendAdultCode(id, AARAVS_NUMBER).expect(202);
      const code = api.lastCode();
      await sweep();
      await profileOf(id).expect(200);
      await passDeadline(id);

      await sweep();

      await vi.waitFor(() => expect(api.texts).toHaveLength(1), WAIT);
      expect(api.texts).toEqual([
        { mobile: AARAVS_NUMBER, template: 'manage-own-records', values: {} },
      ]);
      await profileOf(id).expect(403);
      await agree(id, code).expect(404);
      await expect(inbox()).resolves.toEqual(['Access to a family member has ended']);
      await expect(
        prisma.consent.count({ where: { profileId: id, withdrawnAt: null } }),
      ).resolves.toBe(0);
      await expect(
        prisma.profileLink.findFirst({ where: { profileId: id } }),
      ).resolves.toMatchObject({ endReason: 'ADULT_CONSENT_EXPIRED' });
      await sweep();
      expect(api.texts).toHaveLength(1);
    });

    it('sends the invitation later when the SMS service fails, with the access ended', async () => {
      const { id } = await add(AARAV);
      await turned18(id, 10);
      await sendAdultCode(id, AARAVS_NUMBER).expect(202);
      await passDeadline(id);
      const send = vi.spyOn(api.app.get(SmsSender), 'send');
      send.mockRejectedValueOnce(new PortError('UNAVAILABLE', 'no answer'));

      await queue.add('sweep', {});

      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1), WAIT);
      await profileOf(id).expect(403);
      await vi.waitFor(() => expect(api.texts).toHaveLength(1), WAIT);
      await expect(inbox()).resolves.toEqual(['Access to a family member has ended']);
    });

    it('cannot be avoided by adding the member again without their number', async () => {
      const { id } = await add(AARAV);
      await sendAdultCode(id, AARAVS_NUMBER).expect(409);
      await turned18(id, 10);
      await sendAdultCode(id, AARAVS_NUMBER).expect(202);
      await passDeadline(id);
      await sweep();
      await profileOf(id).expect(403);
      // The hospital keeps his real birth date, so the search has to use that one.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2033-06-21T06:00:00Z') });
      try {
        // The sign-in has expired by then.
        const { accessToken } = await signInAgain(LAKSHMI.mobile);
        const later = { ...lakshmi, accessToken };
        const adult = { ...AARAV, guardianConsentVersion: undefined };

        const refused = await request(adult, later);

        expect(refused.body.code).toBe('MEMBER_HAS_MOBILE');
        const added = await add({ ...adult, mobile: AARAVS_NUMBER }, later);
        expect(added.id).toBe(id);
      } finally {
        vi.useRealTimers();
      }
    });

    it('does not accept the number of a parent as the member’s own', async () => {
      const venkat = await api.register(VENKAT);
      const { id } = await add(AARAV);
      await add({ ...AARAV, mobile: LAKSHMI.mobile }, venkat);
      await turned18(id, 1);

      for (const { mobile } of [LAKSHMI, VENKAT]) {
        const { body } = await sendAdultCode(id, mobile).expect(400);
        expect(body.code).toBe('NOT_THEIR_NUMBER');
      }
    });

    it('needs the consent for each parent separately', async () => {
      const venkat = await api.register(VENKAT);
      const { id } = await add(AARAV);
      await add({ ...AARAV, mobile: LAKSHMI.mobile }, venkat);
      await turned18(id, 1);
      await sendAdultCode(id, AARAVS_NUMBER).expect(202);
      await agree(id, api.lastCode()).expect(204);

      // The number is known now, so Venkat has a deadline too.
      await sweep();

      expect((await members())[0].adultConsent).toBeNull();
      const [forVenkat] = await members(venkat);
      expect(forVenkat.adultConsent).toEqual({
        dueAt: expect.any(String),
        mobile: AARAVS_NUMBER,
      });
      await expect(inbox(venkat)).resolves.toEqual(['A family member is now 18']);
      await passDeadline(id);
      await sweep();
      await profileOf(id, venkat).expect(403);
      await profileOf(id).expect(200);
    });

    it('leads the member to their own record when they register, not to a new one', async () => {
      const { id } = await add(AARAV);
      const dateOfBirth = await turned18(id, 10);
      await sendAdultCode(id, AARAVS_NUMBER).expect(202);
      const token = await api.verifyMobile(AARAVS_NUMBER);
      const details = registration({ dateOfBirth }, token);

      const { body } = await api
        .call('post', 'auth/register', { ...details, fullName: 'Aarav Rao', gender: 'male' })
        .expect(201);

      expect(body.profile).toMatchObject({ id, hisPatientId: PATIENT.aarav });
      expect(body.linkedToExistingRecord).toBe(true);
    });

    it('sets the deadline only once when two jobs run together', async () => {
      const { id } = await add(AARAV);
      await turned18(id, 10);
      await prisma.profile.update({ where: { id }, data: { mobile: AARAVS_NUMBER } });
      const link = await prisma.profileLink.findFirstOrThrow({ where: { profileId: id } });
      const adulthood = api.app.get(AdulthoodService);

      await Promise.all([adulthood.announce(link.id), adulthood.announce(link.id)]);

      await expect(inbox()).resolves.toEqual(['A family member is now 18']);
    });
  });

  async function signInAgain(mobile: string) {
    const body = {
      verificationToken: await api.verifyMobile(mobile),
      device: registration(LAKSHMI, '').device,
    };
    const { body: signedIn } = await api.call('post', 'auth/sign-in', body).expect(200);
    await api.confirmIdentity(signedIn);
    return signedIn;
  }
});
