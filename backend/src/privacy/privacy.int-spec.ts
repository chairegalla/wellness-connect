import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { strFromU8, unzipSync } from 'fflate';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import { PortError } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { ProfileModule } from '../profile/profile.module.js';
import { addPharmacyOrder } from '../testing/pharmacy-order.js';
import { TestApi } from '../testing/test-api.js';
import { EXPORT_QUEUE } from './data-export.service.js';
import type { ExportContent } from './export-archive.js';
import { PrivacyModule } from './privacy.module.js';

const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
// Longer than the first retry of a failed job, which comes after 5 seconds.
const WAIT = { timeout: 20_000, interval: 50 };

describe('consents and data exports', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let storage: FileStorage;
  let queue: Queue;
  let user: { accessToken: string; accountId: string; profile: { id: string } };

  beforeAll(async () => {
    api = await TestApi.start([ProfileModule, PrivacyModule]);
    prisma = api.prisma;
    storage = api.app.get(FileStorage);
    queue = api.app.get(getQueueToken(EXPORT_QUEUE));
  }, 180_000);

  afterAll(() => api?.stop());

  beforeEach(async () => {
    vi.restoreAllMocks();
    await api.reset();
    user = await api.register(LAKSHMI);
  });

  const get = (path: string, token = user.accessToken) =>
    api.call('get', `account/${path}`, undefined, token);
  const post = (path: string, body: object = {}, token = user.accessToken) =>
    api.call('post', `account/${path}`, body, token);
  const actions = async () =>
    (await prisma.auditLog.findMany({ where: { actorId: user.accountId } })).map((e) => e.action);

  describe('consents', () => {
    const setPromotions = (accepted: unknown) =>
      api.call(
        'put',
        'account/consents/promotions',
        { accepted: accepted as boolean },
        user.accessToken,
      );
    const promotions = async () =>
      (await get('consents').expect(200)).body.filter(
        ({ type }: { type: string }) => type === 'PROMOTIONS',
      );

    it('lists what was accepted, with version and date', async () => {
      const { body } = await get('consents').expect(200);

      const accepted = {
        id: expect.any(String),
        textVersion: '1.0',
        grantedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        withdrawnAt: null,
        personName: null,
      };
      expect(body).toHaveLength(2);
      expect(body).toEqual(
        expect.arrayContaining([
          { ...accepted, type: 'TERMS_OF_USE' },
          { ...accepted, type: 'PRIVACY_POLICY' },
        ]),
      );
    });

    it('records giving, withdrawing and giving the promotions consent again', async () => {
      await setPromotions(true).expect(204);
      await setPromotions(false).expect(204);
      expect(await promotions()).toEqual([
        expect.objectContaining({ withdrawnAt: expect.any(String) }),
      ]);

      await setPromotions(true).expect(204);

      const [current, earlier] = await promotions();
      expect(current.withdrawnAt).toBeNull();
      expect(earlier.withdrawnAt).not.toBeNull();
      const changes = (await actions()).filter((action) => action.startsWith('consent.'));
      expect(changes.sort()).toEqual(['consent.given', 'consent.given', 'consent.withdrawn']);
    });

    it('records a double tap once', async () => {
      await Promise.all([setPromotions(true).expect(204), setPromotions(true).expect(204)]);

      expect(await promotions()).toHaveLength(1);
    });

    it('refuses anything but yes or no, and anyone who is not signed in', async () => {
      await setPromotions('yes').expect(400);
      await api.call('get', 'account/consents').expect(401);
    });

    it('names the family member that a consent is about', async () => {
      const child = await addFamilyMember(PATIENT.aarav, { fullName: 'Aarav' });
      await prisma.consent.create({
        data: {
          accountId: user.accountId,
          type: 'GUARDIAN',
          textVersion: '1.0',
          profileId: child.id,
        },
      });

      const { body } = await get('consents').expect(200);

      expect(body[0]).toMatchObject({ type: 'GUARDIAN', personName: 'Aarav' });
    });

    it('withdraws every consent when the account is deleted', async () => {
      await post('deletion').expect(202);

      const open = { accountId: user.accountId, withdrawnAt: null };
      await expect(prisma.consent.count({ where: open })).resolves.toBe(0);
    });
  });

  async function addFamilyMember(
    hisPatientId: string,
    details: { fullName: string; dateOfBirth?: Date; mobile?: string },
  ) {
    return prisma.profile.create({
      data: {
        hisPatientId,
        dateOfBirth: new Date('2018-06-20'),
        gender: 'MALE',
        ...details,
        links: { create: { accountId: user.accountId, relationship: 'CHILD' } },
      },
    });
  }

  const current = async () => (await get('export').expect(200)).body.export;
  const ask = async () => (await post('export').expect(202)).body.export;
  const isReady = () =>
    vi.waitFor(async () => expect((await current())?.status).toBe('ready'), WAIT);
  const sweep = async () => {
    const job = await queue.add('sweep', {});
    await vi.waitFor(async () => expect(await job.getState()).toBe('completed'), WAIT);
  };
  const requestRow = (id: string) => prisma.dataRequest.findUniqueOrThrow({ where: { id } });
  const readyExport = async (): Promise<string> => {
    const { id } = await ask();
    await isReady();
    return id;
  };
  const getLink = async (id: string): Promise<string> => {
    await post(`export/${id}/request-code`).expect(202);
    return (await post(`export/${id}/download`, { code: api.lastCode() }).expect(200)).body.url;
  };
  const open = (url: string) =>
    request(api.app.getHttpServer())
      .get(url)
      .buffer()
      .parse((response, done) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => done(null, Buffer.concat(chunks)));
      });
  const contentOf = async (id: string): Promise<ExportContent> => {
    const { body } = await open(await getLink(id)).expect(200);
    return JSON.parse(strFromU8(unzipSync(body)['your-data.json']!));
  };
  const rows = ({ sections }: ExportContent, title: string) =>
    sections.find((section) => section.title === title)?.rows;

  describe('what an export contains', () => {
    it('has the profile, consents, appointments, payments, medicines, doses, policies and orders', async () => {
      await prisma.medication.create({
        data: {
          profileId: user.profile.id,
          name: 'Metformin',
          dosage: '500 mg',
          frequency: 'Twice a day',
          startDate: new Date('2026-12-01'),
          source: 'MANUAL',
          doseLogs: { create: { scheduledAt: new Date(), status: 'TAKEN' } },
        },
      });
      await prisma.insurancePolicy.create({
        data: {
          profileId: user.profile.id,
          insurerId: 'INS-01',
          policyNumberEncrypted: 'v1.x',
          policyNumberEnding: '5821',
          holderName: 'Venkat Rao',
          validFrom: new Date('2026-06-01'),
          validTo: new Date('2027-05-31'),
          cardFrontKey: 'front',
          cardBackKey: 'back',
        },
      });
      await addPharmacyOrder(api, user.profile.id);
      await prisma.prescriptionUpload.create({
        data: { id: randomUUID(), profileId: user.profile.id, fileKey: 'prescription' },
      });
      await prisma.videoVisit.create({
        data: {
          appointmentId: 'AP-1',
          startsAt: new Date('2026-12-01T12:30:00Z'),
          profileId: user.profile.id,
          doctorJoinedAt: new Date('2026-12-01T12:31:00Z'),
        },
      });
      await prisma.paymentAttempt.create({
        data: {
          accountId: user.accountId,
          profileId: user.profile.id,
          branchId: 'BR-AMP',
          purpose: 'APPOINTMENT',
          targetId: randomUUID(),
          amountPaise: 80_050,
          status: 'PAID',
          idempotencyKey: randomUUID(),
          gatewayOrderId: randomUUID(),
          gatewayPaymentId: randomUUID(),
          paidAt: new Date(),
        },
      });
      const { fullName } = await prisma.profile.findUniqueOrThrow({
        where: { id: user.profile.id },
      });
      const booked = await api.app.get(SchedulingPort).listAppointments(PATIENT.lakshmi);

      const content = await contentOf(await readyExport());

      expect(rows(content, 'Account')).toMatchObject([{ 'Mobile number': LAKSHMI.mobile }]);
      expect(
        rows(content, 'Consents')!
          .map((row) => row.Consent)
          .sort(),
      ).toEqual(['Privacy policy', 'Terms of use']);
      expect(rows(content, `${fullName}: details`)).toMatchObject([
        { 'Hospital ID': PATIENT.lakshmi, 'Date of birth': LAKSHMI.dateOfBirth },
      ]);
      expect(booked).not.toEqual([]);
      expect(rows(content, `${fullName}: appointments`)).toHaveLength(booked.length);
      expect(rows(content, `${fullName}: medicines`)).toMatchObject([{ Medicine: 'Metformin' }]);
      expect(rows(content, `${fullName}: doses`)).toMatchObject([{ Status: 'Taken' }]);
      expect(rows(content, `${fullName}: insurance policies`)).toEqual([
        {
          Insurer: 'Suraksha General Insurance',
          'Policy number ends in': '5821',
          Policyholder: 'Venkat Rao',
          Start: '2026-06-01',
          End: '2027-05-31',
        },
      ]);
      expect(rows(content, `${fullName}: pharmacy orders`)).toMatchObject([
        { Medicine: 'Paracetamol 650 mg Tablet', Packs: '1', 'Amount (Rs)': '32.00' },
      ]);
      expect(rows(content, `${fullName}: uploaded prescriptions`)).toHaveLength(1);
      expect(rows(content, `${fullName}: video consultations`)).toMatchObject([
        { 'Booking ID': 'AP-1', 'Doctor joined': '2026-12-01T12:31:00.000Z' },
      ]);
      expect(rows(content, 'Payments')).toMatchObject([
        { 'Amount (Rs)': '800.50', Status: 'Paid', Person: fullName },
      ]);
      // Reports stay in the hospital system. Hers has one that her doctor has not released.
      expect(JSON.stringify(content)).not.toMatch(/biopsy|histopathology|HbA1c/i);
    });

    it('covers dependants, but not adults with their own number or ended links', async () => {
      const adult = new Date('1980-01-01');
      await addFamilyMember(PATIENT.aarav, { fullName: 'A child', mobile: '+919000000099' });
      await addFamilyMember('MRN-X1', { fullName: 'A parent', dateOfBirth: adult });
      await addFamilyMember('MRN-X2', {
        fullName: 'A spouse',
        dateOfBirth: adult,
        mobile: '+919000000098',
      });
      const former = await addFamilyMember('MRN-X3', { fullName: 'Someone unlinked' });
      await prisma.profileLink.updateMany({
        where: { profileId: former.id },
        data: { endedAt: new Date(), endReason: 'REMOVED_BY_HOLDER' },
      });

      const text = JSON.stringify(await contentOf(await readyExport()));

      expect(text).toContain('A child: details');
      expect(text).toContain('A parent: details');
      expect(text).not.toContain('A spouse');
      expect(text).not.toContain('Someone unlinked');
    });
  });

  describe('preparing an export', () => {
    it('is due within 72 hours, available for 7 days, and announced without health data', async () => {
      await prisma.deviceToken.create({
        data: {
          accountId: user.accountId,
          deviceId: 'd',
          token: 'push-token',
          platform: 'ANDROID',
        },
      });
      const push = vi.spyOn(api.app.get(PushSender), 'send');
      const { id, readyBy, requestedAt } = await ask();
      expect(Date.parse(readyBy) - Date.parse(requestedAt)).toBeCloseTo(72 * HOUR_MS, -4);

      await isReady();

      const { completedAt, fileExpiresAt } = await requestRow(id);
      expect(fileExpiresAt!.getTime() - completedAt!.getTime()).toBe(7 * DAY_MS);
      const message = {
        title: 'Your data is ready',
        body: 'You can download the copy of your data for 7 days.',
      };
      const inbox = await prisma.notification.findMany({ where: { accountId: user.accountId } });
      expect(inbox).toMatchObject([
        { ...message, category: 'ACCOUNT_SECURITY', deepLink: '/download-data' },
      ]);
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1), WAIT);
      expect(push).toHaveBeenCalledWith([
        { ...message, deviceToken: 'push-token', data: { deepLink: '/download-data' } },
      ]);
    });

    it('keeps one export at a time', async () => {
      const [first, second] = await Promise.all([ask(), ask()]);
      expect(second.id).toBe(first.id);
      await isReady();
      expect((await ask()).id).toBe(first.id);
      await expect(prisma.dataRequest.count()).resolves.toBe(1);
    });

    it('tries again when the hospital system is down', async () => {
      vi.spyOn(api.app.get(SchedulingPort), 'listAppointments').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'no answer'),
      );
      await readyExport();
      await expect(prisma.notification.count()).resolves.toBe(1);
    });

    it('is picked up by the sweep when the job was lost', async () => {
      vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('Redis is gone'));
      const { id } = await ask();
      expect((await requestRow(id)).status).toBe('PENDING');

      await sweep();

      await isReady();
    });
  });

  describe('downloading', () => {
    const NOT_AVAILABLE = { code: 'EXPORT_NOT_AVAILABLE' };

    it('needs a code for every download', async () => {
      const id = await readyExport();
      await post(`export/${id}/download`, { code: '123456' }).expect(400);
      await post(`export/${id}/request-code`).expect(202);
      const code = api.lastCode();
      const wrong = { code: code === '000000' ? '111111' : '000000' };
      await post(`export/${id}/download`, wrong)
        .expect(400)
        .expect(({ body }) => expect(body.code).toBe('OTP_INCORRECT'));

      const { body } = await post(`export/${id}/download`, { code }).expect(200);

      expect(body.expiresInSeconds).toBe(600);
      await post(`export/${id}/download`, { code }).expect(400);
      const downloads = (await actions()).filter((action) => action === 'data_export.downloaded');
      expect(downloads).toHaveLength(1);
    });

    it('is refused to another patient', async () => {
      const id = await readyExport();
      const other = await api.register(VENKAT);

      for (const path of [`export/${id}/request-code`, `export/${id}/download`]) {
        const { body } = await post(path, { code: '123456' }, other.accessToken).expect(404);
        expect(body).toMatchObject(NOT_AVAILABLE);
      }
      await post('export/not-an-id/request-code').expect(404);
    });

    it('ends after 7 days, deletes the file and lets the patient ask again', async () => {
      const id = await readyExport();
      const link = await getLink(id);
      await open(link).expect(200);
      await prisma.dataRequest.update({ where: { id }, data: { fileExpiresAt: new Date() } });

      await expect(current()).resolves.toBeNull();
      await post(`export/${id}/request-code`).expect(404);
      await sweep();

      await open(link).expect(404);
      expect((await requestRow(id)).fileKey).toBeNull();
      expect((await ask()).id).not.toBe(id);
    });

    it('lets the patient ask again when the file was lost', async () => {
      const id = await readyExport();
      await storage.delete((await requestRow(id)).fileKey!);
      await post(`export/${id}/request-code`).expect(202);

      const { body } = await post(`export/${id}/download`, { code: api.lastCode() }).expect(404);

      expect(body).toMatchObject(NOT_AVAILABLE);
      await expect(current()).resolves.toBeNull();
    });
  });

  it('deletes the file when the account is deleted', async () => {
    const id = await readyExport();
    const link = await getLink(id);
    await post('deletion').expect(202);

    await sweep();

    await open(link).expect(404);
    expect((await requestRow(id)).fileKey).toBeNull();
  });

  it('does not build an export for an account that was deleted in the meantime', async () => {
    vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('Redis is gone'));
    const { id } = await ask();
    await post('deletion').expect(202);

    await sweep();

    await vi.waitFor(async () => expect((await requestRow(id)).status).toBe('FAILED'), WAIT);
    await expect(prisma.notification.count()).resolves.toBe(0);
  });
});
