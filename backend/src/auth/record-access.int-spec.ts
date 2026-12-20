import { randomUUID } from 'node:crypto';
import type { HttpServer } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BranchesModule } from '../branches/branches.module.js';
import { indianDate } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import { DoctorsModule } from '../doctors/doctors.module.js';
import { FamilyModule } from '../family/family.module.js';
import { HealthModule } from '../health/health.module.js';
import { InsuranceModule } from '../insurance/insurance.module.js';
import { POLICY } from '../integrations/mock/fixtures/insurance.js';
import { MedicationsModule } from '../medications/medications.module.js';
import { CheckoutModule } from '../payments/checkout.module.js';
import { PharmacyModule } from '../pharmacy/pharmacy.module.js';
import { PrivacyModule } from '../privacy/privacy.module.js';
import { ProfileModule } from '../profile/profile.module.js';
import { RecordsModule } from '../records/records.module.js';
import { SupportModule } from '../support/support.module.js';
import { TestApi } from '../testing/test-api.js';
import { VideoModule } from '../video/video.module.js';
import { JPEG } from '../testing/test-files.js';

/*
 * Everything that can be asked for by its ID is asked for by someone it does not belong to. A new
 * route fails here until it is in one of these lists, so that nobody forgets to check it.
 */

// In the mock hospital, she has records of every kind except a deposit request.
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
const INTRUDER = { mobile: '+919555500002', dateOfBirth: '1985-06-20' };
/** Of another patient, Kamala. */
const DEPOSIT = 'DEP-6001';

/** Routes that are not about one profile, so they do not need the `X-Profile-Id` header. */
const WITHOUT_PROFILE =
  /^\/(health|doctor-visit|v1\/(app-config|auth|account|branches|doctors|family|notification|problem-reports|payments\/webhook|mock-|doctor-visits))/;
/** Their IDs are not of a patient's record, or a secret key protects them. */
const NOT_A_RECORD = /^\/v1\/(doctors|mock-files|mock-checkout|doctor-visits)\//;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
type Person = { accessToken: string; accountId: string; profileId: string };
type Route = { method: Method; path: string };
/** Which record of Lakshmi's, what to send, and what the same request gets for one that is missing. */
type Attempt = { id: string; body?: (id: string) => object; code: string };

describe('asking for what belongs to someone else', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let routes: Route[];
  let lakshmi: Person;
  let intruder: Person;
  /** By route, or by route and what is in the body. */
  let attempts: Record<string, Attempt>;

  beforeAll(async () => {
    api = await TestApi.start([
      BranchesModule,
      CheckoutModule,
      DoctorsModule,
      FamilyModule,
      HealthModule,
      InsuranceModule,
      MedicationsModule,
      PharmacyModule,
      PrivacyModule,
      ProfileModule,
      RecordsModule,
      SupportModule,
      VideoModule,
    ]);
    prisma = api.prisma;
    routes = allRoutes();
    lakshmi = await join(LAKSHMI);
    intruder = await join(INTRUDER);
    attempts = await prepare();
  }, 240_000);

  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    return { accessToken, accountId, profileId: profile.id };
  }

  function allRoutes(): Route[] {
    type Layer = { route?: { path: string; methods: Record<string, boolean> } };
    const server = api.app.getHttpAdapter().getInstance() as HttpServer & {
      router: { stack: Layer[] };
    };
    return server.router.stack.flatMap(({ route }) =>
      route
        ? Object.keys(route.methods).map((method) => ({
            method: method as Method,
            path: route.path,
          }))
        : [],
    );
  }

  const send = ({ method, path }: Route, person: Person, profileId: string, body?: object) =>
    api.call(method, path.replace(/^\/v1\//, ''), body, person.accessToken, profileId);

  const denials = () =>
    prisma.auditLog.findMany({
      where: { actorId: intruder.accountId, action: 'record.access_denied' },
      orderBy: { id: 'asc' },
    });

  /** Makes sure that Lakshmi has one of everything. */
  async function prepare(): Promise<Record<string, Attempt>> {
    const { accountId, profileId, accessToken } = lakshmi;
    const mine = async (path: string, body: object, status: number) =>
      (await send({ method: 'post', path }, lakshmi, profileId, body).expect(status)).body;
    const dates = { startDate: new Date(), validFrom: new Date('2026-01-01') };

    const { id: medication } = await prisma.medication.create({
      data: {
        profileId,
        name: 'Metformin 500 mg',
        dosage: '1 tablet',
        frequency: 'Twice a day',
        doseTimes: ['08:00'],
        startDate: dates.startDate,
        source: 'MANUAL',
      },
    });
    const { id: policy } = await prisma.insurancePolicy.create({
      data: {
        profileId,
        insurerId: POLICY.raoFamily.insurerId,
        policyNumberEncrypted: 'unused',
        policyNumberEnding: '5821',
        holderName: 'Venkat Rao',
        validFrom: dates.validFrom,
        validTo: new Date('2099-01-01'),
        cardFrontKey: 'front',
        cardBackKey: 'back',
      },
    });
    const upload = randomUUID();
    await api
      .call('post', 'pharmacy/prescription-uploads', undefined, accessToken, profileId)
      .field('id', upload)
      .attach('file', JPEG, 'mine.jpg')
      .expect(201);
    const { orders } = await mine('/v1/pharmacy/orders', newOrder(), 201);
    const order: string = orders[0].orderId;
    const { id: substitution } = await prisma.pharmacySubstitution.create({
      data: {
        orderId: order,
        itemMedicineId: 'MED-001',
        hisId: 'SUB-1',
        medicineId: 'MED-002',
        name: 'Other',
        packSize: '10',
        unitPricePaise: 100,
        answerBy: new Date(Date.now() + 60 * 60_000),
      },
    });
    const { paymentId } = await mine(
      '/v1/payments',
      { purpose: 'PHARMACY_ORDER', targetId: order },
      201,
    );
    const hold = await prisma.appointmentHold.create({
      data: {
        accountId,
        profileId,
        slotId: 'SL-1',
        doctorId: 'DR-001',
        isVideo: true,
        startsAt: new Date(Date.now() + 86_400_000),
        hisHoldId: 'HOLD-1',
        branchId: 'BR-AMP',
        prepayPaise: 100,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const child = await prisma.profile.create({
      data: {
        hisPatientId: 'MRN-100003',
        fullName: 'Aarav Rao',
        dateOfBirth: new Date('2015-06-20'),
        gender: 'MALE',
        links: { create: { accountId, relationship: 'CHILD' } },
      },
    });
    const consent = await prisma.consent.create({
      data: { accountId, profileId: child.id, type: 'GUARDIAN', textVersion: '1.0' },
    });
    // Another account that can see Lakshmi's data, which only she may end.
    const husband = await join(VENKAT);
    const access = await prisma.profileLink.create({
      data: { accountId: husband.accountId, profileId, relationship: 'SPOUSE' },
    });
    const request = await mine(
      '/v1/family/requests',
      {
        fullName: 'Diya Rao',
        dateOfBirth: indianDate(Date.now() - 5 * 365 * 86_400_000),
        gender: 'female',
        relationship: 'child',
        guardianConsentVersion: '1.0',
      },
      201,
    );
    const phone = await prisma.session.findFirstOrThrow({ where: { accountId } });
    const { export: copy } = await mine('/v1/account/export', {}, 202);

    const APPOINTMENT = { id: 'AP-7001', code: 'APPOINTMENT_NOT_FOUND' };
    const VIDEO = { id: 'AP-7002', code: 'APPOINTMENT_NOT_FOUND' };
    const REPORT = { id: 'RPT-1001', code: 'RECORD_NOT_FOUND' };
    const PRESCRIPTION = { id: 'RX-5001', code: 'RECORD_NOT_FOUND' };
    const VISIT = { id: 'V-9001', code: 'RECORD_NOT_FOUND' };
    const CLAIM = { id: 'CLM-4002', code: 'RECORD_NOT_FOUND' };
    const POLICY_OF_HERS = { id: policy, code: 'POLICY_NOT_FOUND' };
    const MEDICATION = { id: medication, code: 'MEDICATION_NOT_FOUND' };
    const ORDER = { id: order, code: 'ORDER_NOT_FOUND' };
    const PAYMENT = { id: paymentId as string, code: 'PAYMENT_NOT_FOUND' };
    const MEMBER = { id: child.id, code: 'MEMBER_NOT_FOUND' };
    const REQUEST = { id: request.id as string, code: 'FAMILY_REQUEST_EXPIRED' };
    const EXPORT = { id: copy.id as string, code: 'EXPORT_NOT_AVAILABLE' };
    const slot = () => ({ branchId: 'BR-AMP', slotId: 'SL-1' });
    const code = () => ({ code: '123456' });
    return {
      'get /v1/appointments/:appointmentId/alternatives': APPOINTMENT,
      'post /v1/appointments/:appointmentId/accept': {
        ...APPOINTMENT,
        body: () => ({ startsAt: new Date().toISOString() }),
      },
      'post /v1/appointments/:appointmentId/reschedule': { ...APPOINTMENT, body: slot },
      'post /v1/appointments/:appointmentId/in-person': { ...VIDEO, body: slot },
      'post /v1/appointments/:appointmentId/cancel': APPOINTMENT,
      'get /v1/video-visits/:appointmentId': VIDEO,
      'post /v1/video-visits/:appointmentId/consent': {
        ...VIDEO,
        body: () => ({ textVersion: '1.0' }),
      },
      'post /v1/video-visits/:appointmentId/join': VIDEO,
      'get /v1/reports/:reportId': REPORT,
      'get /v1/reports/:reportId/pdf': REPORT,
      'get /v1/prescriptions/:prescriptionId': PRESCRIPTION,
      'get /v1/prescriptions/:prescriptionId/pdf': PRESCRIPTION,
      'get /v1/visits/:visitId': VISIT,
      'get /v1/visits/:visitId/discharge-summary': VISIT,
      'get /v1/visits/:visitId/claim-documents': VISIT,
      'get /v1/insurance/policies/:policyId': POLICY_OF_HERS,
      'patch /v1/insurance/policies/:policyId': {
        ...POLICY_OF_HERS,
        body: () => ({ holderName: 'Someone Else' }),
      },
      'get /v1/insurance/claims/:claimId': CLAIM,
      'patch /v1/medications/:medicationId': {
        ...MEDICATION,
        body: () => ({ dosage: '9 tablets' }),
      },
      'delete /v1/medications/:medicationId': MEDICATION,
      'get /v1/payments/:paymentId': PAYMENT,
      'post /v1/payments/:paymentId/cancel': PAYMENT,
      'get /v1/payments/:paymentId/receipt': PAYMENT,
      'get /v1/bills/:billId': { id: 'BILL-8001', code: 'BILL_NOT_FOUND' },
      'get /v1/pharmacy/prescriptions/:prescriptionId/cart': PRESCRIPTION,
      'get /v1/pharmacy/orders/:orderId': ORDER,
      'post /v1/pharmacy/orders/:orderId/cancel': ORDER,
      'post /v1/pharmacy/orders/:orderId/resume': ORDER,
      'post /v1/pharmacy/orders/:orderId/substitutes/:substitutionId': {
        ...ORDER,
        // Her substitute in the place of the second ID: see `fill`.
        body: () => ({ approve: true }),
      },
      'post /v1/family/requests/:id/send-code': REQUEST,
      'post /v1/family/requests/:id/approve': { ...REQUEST, body: code },
      'post /v1/family/:profileId/adult-consent/send-code': { ...MEMBER, body: () => ({}) },
      'post /v1/family/:profileId/adult-consent': { ...MEMBER, body: code },
      'delete /v1/family/:profileId': MEMBER,
      'delete /v1/family/access/:id': { id: access.id, code: 'ACCESS_NOT_FOUND' },
      'delete /v1/account/devices/:id': { id: phone.id, code: 'DEVICE_NOT_FOUND' },
      'post /v1/account/consents/:id/withdraw': { id: consent.id, code: 'CONSENT_NOT_FOUND' },
      'post /v1/account/export/:id/request-code': EXPORT,
      'post /v1/account/export/:id/download': { ...EXPORT, body: code },

      // By an ID in the body
      'post /v1/medications/from-prescription': {
        ...PRESCRIPTION,
        body: (prescriptionId) => ({ prescriptionId }),
      },
      'post /v1/payments #bill': {
        id: 'BILL-8001',
        code: 'BILL_NOT_FOUND',
        body: (targetId) => ({ purpose: 'BILL', targetId, amountPaise: 100 }),
      },
      'post /v1/payments #deposit': {
        id: DEPOSIT,
        code: 'DEPOSIT_NOT_FOUND',
        body: (targetId) => ({ purpose: 'DEPOSIT', targetId, amountPaise: 100 }),
      },
      'post /v1/payments #appointment': {
        id: hold.id,
        code: 'HOLD_NOT_FOUND',
        body: (targetId) => ({ purpose: 'APPOINTMENT', targetId }),
      },
      'post /v1/payments #order': {
        ...ORDER,
        body: (targetId) => ({ purpose: 'PHARMACY_ORDER', targetId }),
      },
      'post /v1/pharmacy/orders #prescription': {
        ...PRESCRIPTION,
        body: (id) => newOrder({ prescriptionIds: [id] }),
      },
      'post /v1/pharmacy/orders #upload': {
        id: upload,
        code: 'UPLOAD_NOT_FOUND',
        body: (id) => newOrder({ uploadIds: [id] }),
      },
      substitution: { id: substitution, code: '' },
    };
  }

  const newOrder = (changes: object = {}) => ({
    id: randomUUID(),
    branchId: 'BR-AMP',
    items: [{ medicineId: 'MED-001', quantity: 1 }],
    fulfilment: 'pickup',
    ...changes,
  });

  /** A route with a made-up or a real ID in it. */
  function fill(name: string, id: string): Route {
    const [method, path] = name.split(' ') as [Method, string];
    const filled = path
      .replace(':substitutionId', attempts.substitution!.id)
      .replace(/:\w+/, encodeURIComponent(id))
      .replace(/\/cart$/, '/cart?branchId=BR-AMP');
    return { method, path: filled };
  }

  it('covers every route with an ID', () => {
    const withId = routes
      .filter(({ path }) => path.includes(':') && !NOT_A_RECORD.test(path))
      .map(({ method, path }) => `${method} ${path}`)
      // Needs a file: see the test below.
      .filter((name) => name !== 'post /v1/insurance/claims/:claimId/documents');
    const covered = Object.keys(attempts).filter((name) => name.includes(':'));

    expect(withId.length).toBeGreaterThan(30);
    expect(withId.sort()).toEqual(covered.sort());
  });

  it('gives her what is hers, so the IDs below are real', async () => {
    const reads = Object.entries(attempts).filter(
      ([name]) => name.startsWith('get ') && !/receipt|discharge|claim-documents|cart/.test(name),
    );
    for (const [name, { id }] of reads) {
      const { status } = await send(fill(name, id), lakshmi, lakshmi.profileId);
      // The alternatives are only for an appointment that the hospital cancelled.
      const expected = name.endsWith('/alternatives') ? [200, 409] : [200];
      expect(expected, name).toContain(status);
    }
  });

  it('answers as if it did not exist, and logs a security event', async () => {
    const names = Object.keys(attempts).filter((name) => name !== 'substitution');
    for (const name of names) {
      const { id, body, code } = attempts[name]!;
      const before = (await denials()).length;
      const missing = /^[0-9a-f-]{36}$/.test(id) ? randomUUID() : 'NO-1';

      const [real, made] = [
        await send(fill(name, id), intruder, intruder.profileId, body?.(id)),
        await send(fill(name, missing), intruder, intruder.profileId, body?.(missing)),
      ];

      expect(real.status, name).toBe(code === 'UPLOAD_NOT_FOUND' ? 409 : 404);
      expect(real.body, name).toMatchObject({ code });
      expect([made.status, made.body], name).toEqual([real.status, real.body]);
      const logged = (await denials()).slice(before);
      expect(logged, name).toHaveLength(2);
      expect(logged[0], name).toMatchObject({ outcome: 'DENIED', profileId: null });
      expect(logged[0]!.entityId, name).toContain(id);
    }
  });

  it('does the same for a claim document, and changes nothing of hers', async () => {
    const before = (await denials()).length;
    await api
      .call(
        'post',
        'insurance/claims/CLM-4002/documents',
        undefined,
        intruder.accessToken,
        intruder.profileId,
      )
      .field('id', randomUUID())
      .field('documentType', 'Discharge summary')
      .attach('file', JPEG, 'mine.jpg')
      .expect(404);
    expect(await denials()).toHaveLength(before + 1);

    const { profileId } = lakshmi;
    const [medication, policy, order, links] = await Promise.all([
      prisma.medication.findFirstOrThrow({ where: { profileId } }),
      prisma.insurancePolicy.findFirstOrThrow({ where: { profileId } }),
      prisma.pharmacyOrder.findFirstOrThrow({ where: { profileId } }),
      prisma.profileLink.count({ where: { endedAt: null } }),
    ]);
    expect(medication).toMatchObject({ dosage: '1 tablet', removedAt: null });
    expect(policy.holderName).toBe('Venkat Rao');
    expect(order).toMatchObject({ status: 'AWAITING_PAYMENT', cancelReason: null });
    // Her own, her son's, the husband's two, and the intruder's.
    expect(links).toBe(5);
  });

  it('logs doses of a medicine that is not theirs', async () => {
    const before = (await denials()).length;
    const { id: medicationId } = attempts['delete /v1/medications/:medicationId']!;
    const now = new Date().toISOString();
    const doses = [{ medicationId, scheduledAt: now, status: 'taken', recordedAt: now }];

    const route: Route = { method: 'post', path: '/v1/medications/doses' };
    const { body } = await send(route, intruder, intruder.profileId, { doses }).expect(200);

    expect(body).toMatchObject({ doses: [], rejected: [{ reason: 'medication-not-found' }] });
    expect((await denials()).slice(before)).toMatchObject([
      { entityType: 'medication', entityId: medicationId },
    ]);
    expect(await prisma.doseLog.count()).toBe(0);
  });

  it('refuses the profile of someone else on every route that is about a person', async () => {
    const about = routes.filter(({ path }) => !WITHOUT_PROFILE.test(path));
    expect(about.length).toBeGreaterThan(50);
    for (const { method, path } of about) {
      const name = `${method} ${path}`;
      const route = { method, path: path.replace(/:\w+/g, 'X-1') };

      const { status, body } = await send(route, intruder, lakshmi.profileId);

      expect(status, name).toBe(403);
      expect(body, name).toMatchObject({ code: 'PROFILE_NOT_LINKED' });
    }
    const where = { actorId: intruder.accountId, action: 'profile.access_denied' };
    expect(await prisma.auditLog.count({ where })).toBe(about.length);
  });

  it('does not log a doctor who is not there, which is no patient data', async () => {
    const before = (await denials()).length;
    const route: Route = { method: 'get', path: '/v1/doctors/DR-999' };
    await send(route, intruder, intruder.profileId).expect(404);
    expect(await denials()).toHaveLength(before);
  });
});
