import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import { PortError } from '../integrations/ports/common.js';
import { PharmacyPort } from '../integrations/ports/pharmacy.port.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { PHONE, TestApi, registration } from '../testing/test-api.js';
import { ProfileModule } from './profile.module.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Both have hospital records in the mock data. */
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
const NEW_MOBILE = '+919222222222';

describe('profile and account', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let token: string;
  let accountId: string;
  let profileId: string;

  beforeAll(async () => {
    api = await TestApi.start([ProfileModule]);
    prisma = api.prisma;
  }, 180_000);

  afterAll(() => api?.stop());

  beforeEach(async () => {
    vi.restoreAllMocks();
    await api.reset();
    const registered = await api.register(LAKSHMI);
    token = registered.accessToken;
    accountId = registered.accountId;
    profileId = registered.profile.id;
  });

  const getProfile = async () =>
    (await api.call('get', 'profile', undefined, token, profileId)).body;
  const patch = (body: object) => api.call('patch', 'profile', body, token, profileId);
  const requestCode = (mobile: string) =>
    api.call('post', 'account/mobile/request-code', { mobile }, token);
  const changeMobile = (mobile: string, code: string) =>
    api.call('post', 'account/mobile', { mobile, code }, token);

  async function addFamilyMember(hisPatientId: string, fullName: string, ofAccount = accountId) {
    return prisma.profile.upsert({
      where: { hisPatientId },
      create: {
        hisPatientId,
        fullName,
        dateOfBirth: new Date('2015-06-20'),
        gender: 'MALE',
        links: { create: { accountId: ofAccount, relationship: 'CHILD' } },
      },
      update: { links: { create: { accountId: ofAccount, relationship: 'CHILD' } } },
    });
  }

  it.each([
    ['get', 'profile'],
    ['patch', 'profile'],
    ['post', 'account/mobile/request-code'],
    ['post', 'account/mobile'],
    ['get', 'account/deletion'],
    ['post', 'account/deletion'],
  ] as const)('needs a signed-in patient for %s %s', async (method, path) => {
    await api.call(method, path).expect(401);
  });

  describe('profile', () => {
    it('shows the hospital details and the fields that are still empty', async () => {
      await expect(getProfile()).resolves.toEqual({
        id: profileId,
        hisPatientId: PATIENT.lakshmi,
        fullName: 'Lakshmi Prasanna Rao',
        dateOfBirth: '1986-03-14',
        gender: 'female',
        mobile: LAKSHMI.mobile,
        email: null,
        address: null,
        bloodGroup: null,
        allergies: [],
        emergencyContact: null,
      });
    });

    it('saves every field a patient can change', async () => {
      const update = {
        email: 'lakshmi@example.com',
        address: '12 Lake View Road, Hyderabad',
        bloodGroup: 'B+',
        allergies: ['Penicillin', 'Peanuts'],
        emergencyContact: { name: 'Venkat Rao', mobile: VENKAT.mobile, relationship: 'Husband' },
      };
      const response = await patch(update).expect(200);

      expect(response.body).toMatchObject(update);
      await expect(getProfile()).resolves.toEqual(response.body);
    });

    it('changes only the fields that are sent, and clears one with null', async () => {
      await patch({ bloodGroup: 'O-', address: 'Ameerpet', allergies: ['Latex'] }).expect(200);
      await patch({ address: null }).expect(200);

      await expect(getProfile()).resolves.toMatchObject({
        bloodGroup: 'O-',
        address: null,
        allergies: ['Latex'],
      });
    });

    it('keeps an allergy once, whatever its capital letters', async () => {
      const response = await patch({ allergies: ['Penicillin', ' penicillin ', 'Dust'] });

      expect(response.body.allergies).toEqual(['Penicillin', 'Dust']);
    });

    it.each([
      ['the name, which the hospital owns', { fullName: 'Someone Else' }, 'fullName'],
      ['an unknown blood group', { bloodGroup: 'C+' }, 'bloodGroup'],
      ['an empty allergy', { allergies: ['  '] }, 'allergies.0'],
      ['half an emergency contact', { emergencyContact: { name: 'V' } }, 'emergencyContact.mobile'],
    ])('refuses to change %s', async (_label, body, field) => {
      const response = await patch(body).expect(400);

      expect(response.body.fields).toContain(field);
    });

    it('audits which fields changed but never their values', async () => {
      await patch({ allergies: ['Penicillin'], bloodGroup: 'B+' }).expect(200);

      const entry = await prisma.auditLog.findFirstOrThrow({
        where: { actorId: accountId, action: 'profile.updated' },
      });
      expect(entry).toMatchObject({ profileId, metadata: { fields: 'allergies,bloodGroup' } });
    });
  });

  describe('mobile number change', () => {
    it('applies the new number only after its code is entered', async () => {
      await requestCode(NEW_MOBILE).expect(202);
      const code = api.lastCode();
      await expect(getProfile()).resolves.toMatchObject({ mobile: LAKSHMI.mobile });

      await changeMobile(NEW_MOBILE, code === '000000' ? '111111' : '000000').expect(400);
      await expect(getProfile()).resolves.toMatchObject({ mobile: LAKSHMI.mobile });

      await changeMobile(NEW_MOBILE, code).expect(204);
      await expect(getProfile()).resolves.toMatchObject({ mobile: NEW_MOBILE });
    });

    it('signs in with the new number from then on, not the old one', async () => {
      await requestCode(NEW_MOBILE).expect(202);
      await changeMobile(NEW_MOBILE, api.lastCode()).expect(204);

      const withNew = { verificationToken: await api.verifyMobile(NEW_MOBILE), device: PHONE };
      const signedIn = await api.call('post', 'auth/sign-in', withNew).expect(200);
      expect(signedIn.body.accountId).toBe(accountId);
      const withOld = { verificationToken: await api.verifyMobile(LAKSHMI.mobile), device: PHONE };
      await api.call('post', 'auth/sign-in', withOld).expect(404);
    });

    it('refuses the current number, and a code sent for signing in', async () => {
      const same = await requestCode(LAKSHMI.mobile).expect(400);
      expect(same.body.code).toBe('SAME_MOBILE');

      const body = { mobile: NEW_MOBILE, purpose: 'sign-in' };
      await api.call('post', 'auth/otp/request', body).expect(202);
      await changeMobile(NEW_MOBILE, api.lastCode()).expect(400);
    });

    it('says that a number is taken only to someone who can read its SMS', async () => {
      await api.register(VENKAT);
      await requestCode(VENKAT.mobile).expect(202);

      const response = await changeMobile(VENKAT.mobile, api.lastCode()).expect(409);
      expect(response.body.code).toBe('MOBILE_IN_USE');
      await expect(getProfile()).resolves.toMatchObject({ mobile: LAKSHMI.mobile });
    });
  });

  describe('account deletion', () => {
    const summary = () => api.call('get', 'account/deletion', undefined, token);
    const confirm = () => api.call('post', 'account/deletion', {}, token);

    it('lists upcoming appointments, open orders and family members first', async () => {
      const pharmacy = api.app.get(PharmacyPort);
      const order = {
        patientId: PATIENT.lakshmi,
        branchId: 'BR-AMP',
        items: [{ medicineId: 'MED-001', quantity: 1, substituteAllowed: true }],
        fulfilment: 'pickup' as const,
        prescriptionIds: [],
      };
      const open = await pharmacy.placeOrder(order);
      const cancelled = await pharmacy.placeOrder(order);
      await pharmacy.cancelOrder(cancelled.orderId, 'test');
      const child = await addFamilyMember(PATIENT.aarav, 'Aarav Rao');

      const { body } = await summary().expect(200);

      const booked = await api.app.get(SchedulingPort).listAppointments(PATIENT.lakshmi);
      expect(body.upcomingAppointments.length).toBeGreaterThan(0);
      for (const { appointmentId, startsAt } of body.upcomingAppointments) {
        expect(Date.parse(startsAt)).toBeGreaterThan(Date.now());
        expect(booked).toContainEqual(expect.objectContaining({ appointmentId, status: 'booked' }));
      }
      expect(body.openOrders.map(({ orderId }: { orderId: string }) => orderId)).toEqual([
        open.orderId,
      ]);
      expect(body.familyProfiles).toEqual([{ id: child.id, fullName: 'Aarav Rao' }]);
    });

    it('leaves out bookings of a family member that another account also manages', async () => {
      const startsAt = new Date(Date.now() + DAY_MS).toISOString();
      vi.spyOn(api.app.get(SchedulingPort), 'listAppointments').mockImplementation(
        async (patientId) =>
          [{ appointmentId: `for-${patientId}`, status: 'booked', startsAt }] as HisAppointment[],
      );
      await addFamilyMember(PATIENT.aarav, 'Aarav Rao');
      await addFamilyMember(PATIENT.diya, 'Diya Rao');
      const other = await api.register(VENKAT);
      await addFamilyMember(PATIENT.diya, 'Diya Rao', other.accountId);

      const { body } = await summary().expect(200);

      expect(
        body.upcomingAppointments
          .map(({ appointmentId }: { appointmentId: string }) => appointmentId)
          .sort(),
      ).toEqual([`for-${PATIENT.lakshmi}`, `for-${PATIENT.aarav}`].sort());
      expect(body.familyProfiles).toHaveLength(2);
    });

    it('closes the account, signs out every device and records the request', async () => {
      const { body } = await confirm().expect(202);

      const days = (Date.parse(body.erasedAfter) - Date.now()) / DAY_MS;
      expect(days).toBeGreaterThan(29.9);
      expect(days).toBeLessThanOrEqual(30);
      await api.call('get', 'profile', undefined, token, profileId).expect(401);
      const account = await prisma.account.findUniqueOrThrow({
        where: { id: accountId },
        include: { sessions: true, dataRequests: true, profileLinks: true },
      });
      expect(account).toMatchObject({
        status: 'DISABLED',
        disabledAt: expect.any(Date),
        sessions: [{ endReason: 'ACCOUNT_DELETED' }],
        dataRequests: [{ type: 'DELETION', completedAt: null }],
        profileLinks: [{ endReason: 'ACCOUNT_DELETED' }],
      });
      await expect(
        prisma.auditLog.count({
          where: { actorId: accountId, action: 'account.deletion_requested' },
        }),
      ).resolves.toBe(1);
    });

    it('removes family links without touching another account that has the same member', async () => {
      const other = await api.register(VENKAT);
      const child = await addFamilyMember(PATIENT.aarav, 'Aarav Rao');
      await addFamilyMember(PATIENT.aarav, 'Aarav Rao', other.accountId);

      await confirm().expect(202);

      const links = await prisma.profileLink.findMany({
        where: { profileId: child.id, endedAt: null },
      });
      expect(links.map((link) => link.accountId)).toEqual([other.accountId]);
    });

    it('blocks sign-in afterwards but lets the patient register again', async () => {
      await confirm().expect(202);

      const verificationToken = await api.verifyMobile(LAKSHMI.mobile);
      await api.call('post', 'auth/sign-in', { verificationToken, device: PHONE }).expect(404);
      const again = await api
        .call('post', 'auth/register', registration(LAKSHMI, verificationToken))
        .expect(201);
      expect(again.body.accountId).not.toBe(accountId);
      expect(again.body.profile.hisPatientId).toBe(PATIENT.lakshmi);
    });

    it('can still delete when the hospital system is down, though it cannot list bookings', async () => {
      vi.spyOn(api.app.get(SchedulingPort), 'listAppointments').mockRejectedValue(
        new PortError('UNAVAILABLE', 'no answer for MRN-100001'),
      );

      const response = await summary().expect(503);
      expect(response.body.code).toBe('HOSPITAL_UNAVAILABLE');
      expect(response.text).not.toContain('MRN-');
      await confirm().expect(202);
    });
  });
});
