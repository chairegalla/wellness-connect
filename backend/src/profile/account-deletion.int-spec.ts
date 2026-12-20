import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { PATIENT } from '../integrations/mock/fixtures/patients.js';
import type { MockPaymentGatewayAdapter } from '../integrations/mock/mock-payment-gateway.adapter.js';
import { PortError } from '../integrations/ports/common.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import { PharmacyPort, type PharmacyOrder } from '../integrations/ports/pharmacy.port.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { addPharmacyOrder } from '../testing/pharmacy-order.js';
import { TestApi } from '../testing/test-api.js';
import { DELETION_QUEUE } from './account-deletion.processor.js';
import { ProfileModule } from './profile.module.js';

const MINUTE_MS = 60_000;
const LAKSHMI = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
const VENKAT = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
// Longer than the first retry of a failed job, which comes after 5 seconds.
const WAIT = { timeout: 20_000, interval: 50 };

/** The mocks' own records, to set up what the ports have no call for. */
type Records<T> = { [name: string]: Map<string, T> };

describe('what follows an account deletion', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let scheduling: SchedulingPort;
  let pharmacy: PharmacyPort;
  let gateway: MockPaymentGatewayAdapter;
  let queue: Queue;
  let user: { accessToken: string; accountId: string; profile: { id: string } };

  beforeAll(async () => {
    api = await TestApi.start([ProfileModule]);
    prisma = api.prisma;
    scheduling = api.app.get(SchedulingPort);
    pharmacy = api.app.get(PharmacyPort);
    gateway = api.app.get(PaymentGateway);
    queue = api.app.get(getQueueToken(DELETION_QUEUE));
  }, 180_000);

  afterAll(() => api?.stop());

  beforeEach(async () => {
    vi.restoreAllMocks();
    await api.reset();
    (scheduling as unknown as Records<HisAppointment>).appointments!.clear();
    (pharmacy as unknown as Records<PharmacyOrder>).orders!.clear();
    api.texts.length = 0;
    user = await api.register(LAKSHMI);
  });

  function book(patientId: string, minutesAhead: number): string {
    const appointmentId = randomUUID();
    const startsAt = new Date(Date.now() + minutesAhead * MINUTE_MS).toISOString();
    (scheduling as unknown as Records<HisAppointment>).appointments!.set(appointmentId, {
      appointmentId,
      patientId,
      doctorId: 'DR-001',
      branchId: 'BR-AMP',
      mode: 'in-person',
      startsAt,
      endsAt: startsAt,
      status: 'booked',
    });
    return appointmentId;
  }

  async function order(patientId: string, status: PharmacyOrder['status'] = 'placed') {
    const profile = await prisma.profile.findUniqueOrThrow({
      where: { hisPatientId: patientId },
    });
    return addPharmacyOrder(api, profile.id, status);
  }

  /** Pays for a booking or an order. Returns the ID of the payment. */
  async function pay(item: { appointmentId: string } | { orderId: string }, amountPaise: number) {
    const id = randomUUID();
    const { gatewayOrderId } = await gateway.createOrder({
      amountPaise,
      currency: 'INR',
      receipt: id,
      idempotencyKey: id,
    });
    const { payment } = gateway.simulatePayment(gatewayOrderId);
    await prisma.paymentAttempt.create({
      data: {
        id,
        accountId: user.accountId,
        profileId: user.profile.id,
        branchId: 'BR-AMP',
        ...('orderId' in item
          ? { purpose: 'PHARMACY_ORDER', targetId: item.orderId }
          : { purpose: 'APPOINTMENT', targetId: randomUUID(), ...item }),
        amountPaise,
        status: 'PAID',
        idempotencyKey: id,
        gatewayOrderId,
        gatewayPaymentId: payment.gatewayPaymentId,
        paidAt: new Date(),
      },
    });
    return id;
  }

  async function addFamilyMember(hisPatientId: string, accountId = user.accountId) {
    const links = { create: { accountId, relationship: 'CHILD' as const } };
    const details = { fullName: 'A child', dateOfBirth: new Date('2015-06-20') };
    return prisma.profile.upsert({
      where: { hisPatientId },
      create: { hisPatientId, ...details, gender: 'MALE', links },
      update: { links },
    });
  }

  const requestDeletion = (accessToken = user.accessToken) =>
    api.call('post', 'account/deletion', {}, accessToken).expect(202);
  const requestOf = (accountId = user.accountId) =>
    prisma.dataRequest.findFirstOrThrow({ where: { accountId, type: 'DELETION' } });
  const reaches = (status: 'IN_PROGRESS' | 'COMPLETED', accountId?: string) =>
    vi.waitFor(async () => expect((await requestOf(accountId)).status).toBe(status), WAIT);
  const deleteAccount = async () => {
    await requestDeletion();
    await reaches('IN_PROGRESS');
  };
  const sweep = async () => {
    const job = await queue.add('sweep', {});
    await vi.waitFor(async () => expect(await job.getState()).toBe('completed'), WAIT);
  };
  /** Acts as if the 30 days have passed. */
  const erase = async (accountId = user.accountId) => {
    await prisma.dataRequest.updateMany({ where: { accountId }, data: { dueAt: new Date() } });
    await sweep();
    await reaches('COMPLETED', accountId);
  };
  const statusOf = async (id: string) => (await scheduling.getAppointment(id))!.status;
  /** At the pharmacy, which has to agree with our own row. */
  const orderStatus = async (id: string) => {
    const { hisOrderId, status } = await prisma.pharmacyOrder.findUniqueOrThrow({ where: { id } });
    const order = (await pharmacy.getOrder(hisOrderId!))!;
    expect(status.toLowerCase().replaceAll('_', '-')).toBe(order.status);
    return order.status;
  };
  const refunds = () =>
    prisma.refund.findMany({
      select: { paymentAttemptId: true, amountPaise: true, status: true, gatewayRefundId: true },
    });

  describe('cancelling and refunding', () => {
    it('cancels bookings and orders, and refunds them under the usual rules', async () => {
      const early = book(PATIENT.lakshmi, 125);
      const late = book(PATIENT.lakshmi, 115);
      const placed = await order(PATIENT.lakshmi);
      const onItsWay = await order(PATIENT.lakshmi, 'out-for-delivery');
      const earlyPayment = await pay({ appointmentId: early }, 80_000);
      await pay({ appointmentId: late }, 60_000);
      const orderPayment = await pay({ orderId: placed }, 12_550);
      await pay({ orderId: onItsWay }, 9_900);

      await deleteAccount();

      await expect(Promise.all([early, late].map(statusOf))).resolves.toEqual([
        'cancelled',
        'cancelled',
      ]);
      await expect(orderStatus(placed)).resolves.toBe('cancelled');
      await expect(orderStatus(onItsWay)).resolves.toBe('out-for-delivery');
      const started = { status: 'INITIATED', gatewayRefundId: expect.any(String) };
      const all = await refunds();
      expect(all).toHaveLength(2);
      expect(all).toEqual(
        expect.arrayContaining([
          { paymentAttemptId: earlyPayment, amountPaise: 80_000, ...started },
          { paymentAttemptId: orderPayment, amountPaise: 12_550, ...started },
        ]),
      );
      expect(api.texts).toEqual([
        { mobile: LAKSHMI.mobile, template: 'refund-started', values: { amount: '925.50' } },
      ]);
    });

    it('cancels orders that were not paid yet, or not sent to the pharmacy', async () => {
      const unpaid = await order(PATIENT.lakshmi);
      const unsent = await order(PATIENT.lakshmi);
      const notSent = { hisOrderId: null, sentAt: null };
      await prisma.pharmacyOrder.update({
        where: { id: unpaid },
        data: { ...notSent, status: 'AWAITING_PAYMENT', placedAt: null },
      });
      await prisma.pharmacyOrder.update({ where: { id: unsent }, data: notSent });
      await pay({ orderId: unsent }, 3_200);

      await deleteAccount();

      await expect(prisma.pharmacyOrder.findMany()).resolves.toMatchObject([
        { status: 'CANCELLED', cancelReason: 'PATIENT' },
        { status: 'CANCELLED', cancelReason: 'PATIENT' },
      ]);
      await expect(refunds()).resolves.toMatchObject([{ amountPaise: 3_200 }]);
    });

    it('refunds a video consultation that the doctor missed', async () => {
      const id = book(PATIENT.lakshmi, -20);
      const appointment = (await scheduling.getAppointment(id))!;
      const startsAt = new Date(appointment.startsAt);
      const { appointments } = scheduling as unknown as {
        appointments: Map<string, typeof appointment>;
      };
      appointments.set(id, { ...appointment, mode: 'video' });
      await prisma.videoVisit.create({
        data: {
          appointmentId: id,
          startsAt,
          profileId: user.profile.id,
          doctorMissedAt: new Date(),
        },
      });
      await pay({ appointmentId: id }, 48_000);

      await deleteAccount();

      await expect(statusOf(id)).resolves.toBe('cancelled');
      await expect(refunds()).resolves.toMatchObject([{ amountPaise: 48_000 }]);
    });

    it('sends no SMS when nothing was paid, and leaves past visits alone', async () => {
      const upcoming = book(PATIENT.lakshmi, 300);
      const past = book(PATIENT.lakshmi, -300);

      await deleteAccount();

      await expect(statusOf(upcoming)).resolves.toBe('cancelled');
      await expect(statusOf(past)).resolves.toBe('booked');
      expect(api.texts).toEqual([]);
    });

    it('covers family members, except those another account also manages', async () => {
      const other = await api.register(VENKAT);
      await addFamilyMember(PATIENT.aarav);
      await addFamilyMember(PATIENT.diya);
      await addFamilyMember(PATIENT.diya, other.accountId);
      const ofOnlyMine = book(PATIENT.aarav, 300);
      const ofShared = book(PATIENT.diya, 300);

      await deleteAccount();

      await expect(statusOf(ofOnlyMine)).resolves.toBe('cancelled');
      await expect(statusOf(ofShared)).resolves.toBe('booked');
    });

    it('tries again when the hospital system is down', async () => {
      const appointmentId = book(PATIENT.lakshmi, 300);
      vi.spyOn(scheduling, 'listAppointments').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'no answer'),
      );

      await deleteAccount();

      await expect(statusOf(appointmentId)).resolves.toBe('cancelled');
    });

    it('still refunds, once, when it stops between cancelling and refunding', async () => {
      const appointmentId = book(PATIENT.lakshmi, 300);
      const payment = await pay({ appointmentId }, 80_000);
      const createRefund = vi
        .spyOn(gateway, 'createRefund')
        .mockRejectedValueOnce(new PortError('UNAVAILABLE', 'no answer'));

      await deleteAccount();

      expect(createRefund).toHaveBeenCalledTimes(2);
      await expect(refunds()).resolves.toEqual([
        {
          paymentAttemptId: payment,
          amountPaise: 80_000,
          status: 'INITIATED',
          gatewayRefundId: expect.any(String),
        },
      ]);
      expect(api.texts).toHaveLength(1);
    });

    it('refunds only what was not refunded before', async () => {
      const orderId = await order(PATIENT.lakshmi);
      const paymentAttemptId = await pay({ orderId }, 50_000);
      await prisma.refund.create({
        data: {
          paymentAttemptId,
          amountPaise: 20_000,
          reason: 'An item was out of stock',
          status: 'PROCESSED',
          idempotencyKey: randomUUID(),
        },
      });

      await deleteAccount();

      const amounts = (await refunds()).map(({ amountPaise }) => amountPaise);
      expect(amounts.sort()).toEqual([20_000, 30_000]);
    });

    it('records a refund the gateway refuses and tells the patient', async () => {
      await pay({ appointmentId: book(PATIENT.lakshmi, 300) }, 80_000);
      vi.spyOn(gateway, 'createRefund').mockRejectedValue(new PortError('REJECTED', 'too old'));
      const log = vi.spyOn(Logger.prototype, 'error');

      await deleteAccount();

      expect(await refunds()).toMatchObject([{ status: 'FAILED', gatewayRefundId: null }]);
      expect(api.texts).toEqual([
        { mobile: LAKSHMI.mobile, template: 'refund-delayed', values: { amount: '800.00' } },
      ]);
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ refundId: expect.any(String) }),
        'Refund refused: staff must handle it',
      );
    });

    it('does not touch what a patient booked after registering again', async () => {
      const list = vi
        .spyOn(scheduling, 'listAppointments')
        .mockRejectedValue(new PortError('UNAVAILABLE', 'no answer'));
      await requestDeletion();
      await vi.waitFor(() => expect(list).toHaveBeenCalled(), WAIT);
      await api.register(LAKSHMI);
      const appointmentId = book(PATIENT.lakshmi, 300);
      list.mockRestore();

      await reaches('IN_PROGRESS');

      await expect(statusOf(appointmentId)).resolves.toBe('booked');
    });

    it('is picked up by the sweep when the job was lost', async () => {
      const appointmentId = book(PATIENT.lakshmi, 300);
      vi.spyOn(queue, 'add').mockRejectedValueOnce(new Error('Redis is gone'));
      await requestDeletion();
      expect((await requestOf()).status).toBe('PENDING');

      await sweep();

      await reaches('IN_PROGRESS');
      await expect(statusOf(appointmentId)).resolves.toBe('cancelled');
    });
  });

  describe('erasing after 30 days', () => {
    const addMedicine = (profileId: string) =>
      prisma.medication.create({
        data: {
          profileId,
          name: 'Metformin',
          dosage: '500 mg',
          frequency: 'Twice a day',
          startDate: new Date('2026-12-01'),
          source: 'MANUAL',
          doseLogs: { create: { scheduledAt: new Date(), status: 'TAKEN' } },
        },
      });

    const CARD = {
      fileName: 'card.pdf',
      contentType: 'application/pdf',
      data: Buffer.from('%PDF-'),
    };
    /** With a card whose two sides are in the file storage, under these keys. */
    async function addPolicy(profileId: string) {
      const keys = { cardFrontKey: randomUUID(), cardBackKey: randomUUID() };
      for (const key of Object.values(keys)) await api.app.get(FileStorage).save(key, CARD);
      await prisma.insurancePolicy.create({
        data: {
          ...keys,
          profileId,
          insurerId: 'INS-01',
          policyNumberEncrypted: 'v1.x',
          policyNumberEnding: '5821',
          holderName: 'Venkat Rao',
          validFrom: new Date('2026-06-01'),
          validTo: new Date('2030-05-31'),
        },
      });
      return Object.values(keys);
    }

    it('erases the app data, and keeps payments and the audit log without a person', async () => {
      const { accountId, profile } = user;
      const paymentId = await pay({ appointmentId: book(PATIENT.lakshmi, 300) }, 80_000);
      await addMedicine(profile.id);
      const cards = await addPolicy(profile.id);
      await addPharmacyOrder(api, profile.id, 'delivered');
      const prescription = randomUUID();
      await api.app.get(FileStorage).save(prescription, CARD);
      await prisma.prescriptionUpload.create({
        data: { id: randomUUID(), profileId: profile.id, fileKey: prescription },
      });
      await prisma.deviceToken.create({
        data: { accountId, deviceId: 'd', token: 'push-token', platform: 'ANDROID' },
      });
      await prisma.notification.create({
        data: { accountId, profileId: profile.id, category: 'PAYMENTS', title: 't', body: 'b' },
      });
      await prisma.notificationPreference.create({
        data: { accountId, category: 'PROMOTIONS', pushEnabled: true },
      });
      await prisma.problemReport.create({
        data: {
          id: randomUUID(),
          accountId,
          reference: 'ABCD2345',
          topic: 'other',
          kind: 'idea',
          appVersion: '1.0.0',
          deviceModel: 'Pixel 9',
          platform: 'ANDROID',
        },
      });
      const visit = { profileId: profile.id, joinedAccountId: accountId };
      await prisma.videoVisit.create({
        data: { ...visit, appointmentId: 'AP-1', startsAt: new Date() },
      });
      await deleteAccount();
      const auditBefore = await prisma.auditLog.count({ where: { actorId: accountId } });

      await erase();

      for (const table of [
        'profile',
        'profileLink',
        'consent',
        'medication',
        'doseLog',
        'insurancePolicy',
        'pharmacyOrder',
        'pharmacyOrderItem',
        'prescriptionUpload',
        'videoVisit',
        'session',
        'refreshToken',
        'deviceToken',
        'notification',
        'notificationPreference',
        'problemReport',
      ] as const) {
        const { count } = prisma[table] as unknown as { count: () => Promise<number> };
        expect(await count(), table).toBe(0);
      }
      for (const key of [...cards, prescription]) {
        await expect(api.app.get(FileStorage).read(key)).rejects.toThrow('not found');
      }
      await expect(prisma.account.findUnique({ where: { id: accountId } })).resolves.toMatchObject({
        status: 'ERASED',
        mobile: null,
        erasedAt: expect.any(Date),
      });
      await expect(
        prisma.paymentAttempt.findUnique({ where: { id: paymentId }, include: { refunds: true } }),
      ).resolves.toMatchObject({
        accountId,
        profileId: null,
        amountPaise: 80_000,
        refunds: [{ amountPaise: 80_000 }],
      });
      await expect(prisma.auditLog.count({ where: { actorId: accountId } })).resolves.toBe(
        auditBefore,
      );
      await expect(
        prisma.auditLog.count({ where: { action: 'account.erased', entityId: accountId } }),
      ).resolves.toBe(1);
    });

    it('erases nothing before the 30 days are over', async () => {
      await deleteAccount();
      await sweep();

      expect((await requestOf()).status).toBe('IN_PROGRESS');
      await expect(prisma.profile.count()).resolves.toBe(1);
    });

    it('keeps a family member that another account manages', async () => {
      const other = await api.register(VENKAT);
      const child = await addFamilyMember(PATIENT.aarav);
      await addFamilyMember(PATIENT.aarav, other.accountId);
      await addMedicine(child.id);
      const [card] = await addPolicy(child.id);
      await prisma.videoVisit.create({
        data: {
          appointmentId: 'AP-1',
          startsAt: new Date(),
          profileId: child.id,
          joinedAccountId: user.accountId,
        },
      });
      await deleteAccount();

      await erase();

      await expect(prisma.videoVisit.findMany()).resolves.toMatchObject([
        { joinedAccountId: null },
      ]);

      const left = await prisma.profile.findMany({ include: { links: true } });
      expect(left.map(({ id }) => id).sort()).toEqual([child.id, other.profile.id].sort());
      expect(left.flatMap(({ links }) => links.map(({ accountId }) => accountId))).toEqual([
        other.accountId,
        other.accountId,
      ]);
      await expect(prisma.medication.count()).resolves.toBe(1);
      await expect(api.app.get(FileStorage).read(card!)).resolves.toBeDefined();
    });

    it('keeps the profile of a patient who registered again', async () => {
      const payment = await pay({ orderId: await order(PATIENT.lakshmi) }, 5_000);
      await deleteAccount();
      const again = await api.register(LAKSHMI);
      expect(again.profile.id).toBe(user.profile.id);

      await erase();

      await api.call('get', 'profile', undefined, again.accessToken, again.profile.id).expect(200);
      // The old payment no longer leads to the person.
      await expect(
        prisma.paymentAttempt.findUnique({ where: { id: payment } }),
      ).resolves.toMatchObject({ accountId: user.accountId, profileId: null });
    });

    it('keeps a shared family member until both accounts are erased', async () => {
      const other = await api.register(VENKAT);
      const child = await addFamilyMember(PATIENT.aarav);
      await addFamilyMember(PATIENT.aarav, other.accountId);
      const isKept = async () => (await prisma.profile.count({ where: { id: child.id } })) === 1;
      await deleteAccount();
      await requestDeletion(other.accessToken);
      await reaches('IN_PROGRESS', other.accountId);

      await erase();
      await expect(isKept()).resolves.toBe(true);
      await erase(other.accountId);
      await expect(isKept()).resolves.toBe(false);
    });

    it('waits, and raises an error, while bookings are not settled', async () => {
      vi.spyOn(scheduling, 'listAppointments').mockRejectedValue(
        new PortError('UNAVAILABLE', 'no answer'),
      );
      const log = vi.spyOn(Logger.prototype, 'error');
      await requestDeletion();
      await prisma.dataRequest.updateMany({ data: { dueAt: new Date() } });

      await sweep();

      expect(log).toHaveBeenCalledWith(
        { requestId: (await requestOf()).id },
        'Erasure is overdue: bookings are not settled yet',
      );
      await expect(prisma.profile.count()).resolves.toBe(1);
    });
  });
});
