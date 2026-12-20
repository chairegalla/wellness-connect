import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import {
  appointmentListSchema,
  bookingSchema,
  slotTakenSchema,
  type AppointmentList,
  type NewBooking,
} from '@wellness/contracts';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { MockPaymentGatewayAdapter } from '../integrations/mock/mock-payment-gateway.adapter.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import {
  SchedulingPort,
  type ConsultationMode,
  type HisAppointment,
  type Slot,
} from '../integrations/ports/scheduling.port.js';
import { TestApi } from '../testing/test-api.js';
import { AppointmentsModule } from './appointments.module.js';
import { HOLD_QUEUE, HoldService } from './hold.service.js';

const ASHA = { mobile: '+919555500001', dateOfBirth: '1990-01-15' };
const RAVI = { mobile: '+919555500002', dateOfBirth: '1985-06-20' };
const DOCTOR = 'DR-001';
const MINUTE = 60_000;

type Person = {
  accessToken: string;
  accountId: string;
  profileId: string;
  hisPatientId: string;
};

describe('appointments', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let scheduling: SchedulingPort;
  let gateway: MockPaymentGatewayAdapter;
  let holds: HoldService;
  let queue: Queue;
  let asha: Person;
  let ravi: Person;
  let made: Set<string>;

  beforeAll(async () => {
    api = await TestApi.start([AppointmentsModule]);
    prisma = api.prisma;
    scheduling = api.app.get(SchedulingPort);
    gateway = api.app.get(PaymentGateway);
    holds = api.app.get(HoldService);
    queue = api.app.get(getQueueToken(HOLD_QUEUE));
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    asha = await join(ASHA);
    ravi = await join(RAVI);
    made = new Set();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    // The mock hospital keeps its appointments, and registering again finds the same patients.
    const { appointments } = scheduling as unknown as {
      appointments: Map<string, HisAppointment>;
    };
    for (const [id, { patientId }] of appointments) {
      if ([asha, ravi].some(({ hisPatientId }) => hisPatientId === patientId)) {
        appointments.delete(id);
      }
    }
  });
  afterAll(() => api?.stop());

  async function join(person: { mobile: string; dateOfBirth: string }): Promise<Person> {
    const { accessToken, accountId, profile } = await api.register(person);
    const { hisPatientId } = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
    return { accessToken, accountId, profileId: profile.id, hisPatientId };
  }

  async function freeSlots(mode: ConsultationMode = 'in-person'): Promise<Slot[]> {
    const now = Date.now();
    const slots = await scheduling.listSlots({
      doctorId: DOCTOR,
      branchId: 'BR-AMP',
      mode,
      from: new Date(now).toISOString(),
      to: new Date(now + 14 * DAY_MS).toISOString(),
    });
    // Not used by an earlier test, whose hold may still be there.
    return slots.filter(({ slotId }) => !made.has(slotId));
  }

  const firstFree = async (mode?: ConsultationMode) => (await freeSlots(mode))[0]!;

  const book = (person: Person, slot: Slot, changes: Partial<NewBooking> = {}) => {
    made.add(slot.slotId);
    const { doctorId, branchId, mode, slotId } = slot;
    const body = { doctorId, branchId, mode, slotId, ...changes };
    return api.call('post', 'appointments', body, person.accessToken, person.profileId);
  };

  async function holdVideo(person: Person, slot: Slot) {
    const booking = bookingSchema.parse((await book(person, slot).expect(201)).body);
    if (booking.status !== 'awaiting-payment') throw new Error('Expected a hold');
    return booking;
  }

  async function list({ accessToken, profileId }: Person): Promise<AppointmentList> {
    const response = api.call('get', 'appointments', undefined, accessToken, profileId);
    return appointmentListSchema.parse((await response.expect(200)).body);
  }

  async function pay({ accountId, profileId }: Person, holdId: string, amountPaise: number) {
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
        accountId,
        profileId,
        branchId: 'BR-AMP',
        purpose: 'APPOINTMENT',
        targetId: holdId,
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

  const runOut = (holdId: string) =>
    prisma.appointmentHold.update({
      where: { id: holdId },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
  const rowOf = (holdId: string) =>
    prisma.appointmentHold.findUniqueOrThrow({ where: { id: holdId } });
  const isFree = async ({ slotId, mode }: Slot) => {
    made.delete(slotId);
    return (await freeSlots(mode)).some((slot) => slot.slotId === slotId);
  };

  describe('booking in person', () => {
    it('books the slot at once, with the fee due at the branch', async () => {
      const slot = await firstFree();

      const booking = bookingSchema.parse((await book(asha, slot).expect(201)).body);

      expect(booking).toMatchObject({
        status: 'booked',
        feeDuePaise: 60_000,
        appointment: {
          status: 'confirmed',
          mode: 'in-person',
          startsAt: slot.startsAt,
          doctor: { doctorId: DOCTOR, name: 'Dr. Ananya Rao', specialty: 'General Medicine' },
          branch: { branchId: 'BR-AMP', name: 'Wellness Hospitals - Ameerpet' },
        },
      });
      const { appointment } = booking as Extract<typeof booking, { status: 'booked' }>;
      await expect(scheduling.getAppointment(appointment.appointmentId)).resolves.toMatchObject({
        patientId: asha.hisPatientId,
      });
      await expect(isFree(slot)).resolves.toBe(false);
      await expect(
        prisma.auditLog.findFirst({ where: { entityId: appointment.appointmentId } }),
      ).resolves.toMatchObject({
        action: 'appointment.booked',
        actorId: asha.accountId,
        profileId: asha.profileId,
      });
    });

    it('gives a slot to only one of two patients who choose it at the same moment', async () => {
      const slot = await firstFree();

      const answers = await Promise.all([book(asha, slot), book(ravi, slot)]);

      expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
      const refused = answers.find(({ status }) => status === 409)!;
      expect(refused.body.code).toBe('SLOT_TAKEN');
      const { nextSlots } = slotTakenSchema.parse(refused.body);
      expect(nextSlots).toHaveLength(5);
      expect(nextSlots.map(({ slotId }) => slotId)).not.toContain(slot.slotId);
      for (const next of nextSlots) {
        expect(next).toMatchObject({ branchId: slot.branchId, mode: slot.mode });
      }
      const booked = [await list(asha), await list(ravi)].flatMap(({ upcoming }) => upcoming);
      expect(booked).toHaveLength(1);
    });

    it('says the same when the slot goes between the check and the hold', async () => {
      vi.spyOn(scheduling, 'holdSlot').mockRejectedValueOnce(new PortError('CONFLICT', 'Taken'));

      const { body } = await book(asha, await firstFree()).expect(409);

      expect(body.code).toBe('SLOT_TAKEN');
      await expect(prisma.appointmentHold.count()).resolves.toBe(0);
    });

    it('answers a repeated request with the same booking', async () => {
      const slot = await firstFree();
      const first = await book(asha, slot).expect(201);

      const second = await book(asha, slot).expect(201);

      expect(second.body).toEqual(first.body);
      expect((await list(asha)).upcoming).toHaveLength(1);
    });

    it('finishes a booking whose answer from the hospital was lost', async () => {
      const slot = await firstFree();
      const confirmHold = scheduling.confirmHold.bind(scheduling);
      vi.spyOn(scheduling, 'confirmHold').mockImplementationOnce(async (holdId) => {
        await confirmHold(holdId);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await book(asha, slot).expect(503);

      const { body } = await book(asha, slot).expect(201);

      expect(body.status).toBe('booked');
      expect((await list(asha)).upcoming).toHaveLength(1);
    });

    it('books a slot again after the first booking was cancelled', async () => {
      const slot = await firstFree();
      const first = (await book(asha, slot).expect(201)).body.appointment.appointmentId;
      await scheduling.cancelAppointment(first, 'Test');

      const second = (await book(asha, slot).expect(201)).body.appointment.appointmentId;

      expect(second).not.toBe(first);
    });

    it('does not take an appointment that was moved away for a booking of this slot', async () => {
      const [slot, other] = await freeSlots();
      const { body } = await book(asha, slot!).expect(201);
      await scheduling.rescheduleAppointment(body.appointment.appointmentId, other!.slotId);
      await book(ravi, slot!).expect(201);

      await book(asha, slot!).expect(409);
    });
  });

  describe('what is refused', () => {
    it('refuses an unknown doctor', async () => {
      const { body } = await book(asha, await firstFree(), { doctorId: 'DR-999' }).expect(404);
      expect(body.code).toBe('DOCTOR_NOT_FOUND');
    });

    it('never books a video slot as a visit that needs no payment', async () => {
      const slot = await firstFree('video');
      await book(asha, slot, { mode: 'in-person' }).expect(409);

      await book(asha, slot).expect(201);
      const { body } = await book(asha, slot, { mode: 'in-person' }).expect(201);

      expect(body.status).toBe('awaiting-payment');
      expect((await list(asha)).upcoming).toEqual([]);
    });

    it('does not give away a video consultation that has no fee', async () => {
      const doctor = (await scheduling.getDoctor(DOCTOR))!;
      vi.spyOn(scheduling, 'getDoctor').mockResolvedValue({ ...doctor, fees: [] });

      await book(asha, await firstFree('video')).expect(503);

      await expect(prisma.appointmentHold.count()).resolves.toBe(0);
    });

    it("refuses to book or list for someone else's profile", async () => {
      const intruder = { ...asha, profileId: ravi.profileId };
      await book(intruder, await firstFree()).expect(403);
      await api
        .call('get', 'appointments', undefined, intruder.accessToken, intruder.profileId)
        .expect(403);
    });

    it('refuses a body with missing or unknown fields', async () => {
      const call = (body: object) =>
        api.call('post', 'appointments', body, asha.accessToken, asha.profileId);
      await call({ doctorId: DOCTOR }).expect(400);
      await book(asha, await firstFree(), { amountPaise: 1 } as object).expect(400);
    });
  });

  describe('a video slot', () => {
    it('is held for 10 minutes and not booked', async () => {
      const slot = await firstFree('video');

      const hold = await holdVideo(asha, slot);

      expect(hold.amountPaise).toBe(48_000);
      const left = Date.parse(hold.expiresAt) - Date.now();
      expect(left).toBeGreaterThan(9 * MINUTE);
      expect(left).toBeLessThanOrEqual(10 * MINUTE);
      expect((await list(asha)).upcoming).toEqual([]);
      await book(ravi, slot).expect(409);
      // The same patient gets the same hold, not a second one or more time.
      await expect(holdVideo(asha, slot)).resolves.toEqual(hold);
    });

    it('has a job that releases it when its time is up', async () => {
      const hold = await holdVideo(asha, await firstFree('video'));

      const job = await vi.waitFor(async () => {
        const waiting = await queue.getDelayed();
        const found = waiting.find(({ data }) => data.holdId === hold.holdId);
        expect(found).toBeDefined();
        return found!;
      });

      expect(job.name).toBe('release');
      const dueIn = job.timestamp + job.delay - Date.parse(hold.expiresAt);
      expect(Math.abs(dueIn)).toBeLessThan(1_000);
    });

    it('is free for others once the job has run', async () => {
      const slot = await firstFree('video');
      const hold = await holdVideo(asha, slot);
      await runOut(hold.holdId);

      await queue.add('release', { holdId: hold.holdId });

      await vi.waitFor(
        async () => expect((await rowOf(hold.holdId)).status).toBe('RELEASED'),
        10_000,
      );
      await expect(isFree(slot)).resolves.toBe(true);
      expect((await list(asha)).upcoming).toEqual([]);
      await holdVideo(ravi, slot);
    });

    it('stays held while there is time left', async () => {
      const slot = await firstFree('video');
      const hold = await holdVideo(asha, slot);

      await holds.release(hold.holdId);

      expect((await rowOf(hold.holdId)).status).toBe('HELD');
      await expect(isFree(slot)).resolves.toBe(false);
    });

    it('is found by the sweep when its job was lost', async () => {
      const { holdId } = await holdVideo(asha, await firstFree('video'));
      await vi.waitFor(async () => expect(await queue.getDelayedCount()).toBeGreaterThan(0));
      await queue.drain(true);
      await runOut(holdId);

      await holds.sweep();

      await vi.waitFor(async () => expect((await rowOf(holdId)).status).toBe('RELEASED'), 10_000);
    });

    it('can be held again by the same patient after its time is up', async () => {
      const slot = await firstFree('video');
      const first = await holdVideo(asha, slot);
      await runOut(first.holdId);

      const second = await holdVideo(asha, slot);

      expect(second.holdId).not.toBe(first.holdId);
    });
  });

  describe('a paid video slot', () => {
    it('becomes an appointment, whose ID is saved on the payment', async () => {
      const hold = await holdVideo(asha, await firstFree('video'));
      const paymentId = await pay(asha, hold.holdId, hold.amountPaise);

      await expect(holds.confirmPaid(paymentId)).resolves.toBe('booked');

      const { upcoming } = await list(asha);
      expect(upcoming).toEqual([expect.objectContaining({ status: 'confirmed', mode: 'video' })]);
      const { appointmentId } = upcoming[0]!;
      await expect(
        prisma.paymentAttempt.findUniqueOrThrow({ where: { id: paymentId } }),
      ).resolves.toMatchObject({ appointmentId });
      expect(await rowOf(hold.holdId)).toMatchObject({ status: 'BOOKED', appointmentId });

      // A repeated webhook and a late release change nothing.
      await expect(holds.confirmPaid(paymentId)).resolves.toBe('booked');
      await runOut(hold.holdId);
      await holds.release(hold.holdId);
      expect((await list(asha)).upcoming).toHaveLength(1);
      await expect(prisma.refund.count()).resolves.toBe(0);
    });

    it('is refunded once when the payment comes after the release', async () => {
      const slot = await firstFree('video');
      const hold = await holdVideo(asha, slot);
      await runOut(hold.holdId);
      await holds.release(hold.holdId);
      await holdVideo(ravi, slot);
      const paymentId = await pay(asha, hold.holdId, hold.amountPaise);

      await expect(holds.confirmPaid(paymentId)).resolves.toBe('refunded');
      await expect(holds.confirmPaid(paymentId)).resolves.toBe('refunded');

      expect((await list(asha)).upcoming).toEqual([]);
      const refunds = await prisma.refund.findMany();
      expect(refunds).toEqual([
        expect.objectContaining({ paymentAttemptId: paymentId, amountPaise: hold.amountPaise }),
      ]);
      expect(refunds[0]!.gatewayRefundId).not.toBeNull();
    });

    it('is freed and refunded when the account was deleted meanwhile', async () => {
      const slot = await firstFree('video');
      const hold = await holdVideo(asha, slot);
      const paymentId = await pay(asha, hold.holdId, hold.amountPaise);
      await prisma.account.update({ where: { id: asha.accountId }, data: { status: 'DISABLED' } });

      await expect(holds.confirmPaid(paymentId)).resolves.toBe('refunded');

      await expect(isFree(slot)).resolves.toBe(true);
    });

    it('is neither booked nor refunded while the hospital system is down', async () => {
      const hold = await holdVideo(asha, await firstFree('video'));
      const paymentId = await pay(asha, hold.holdId, hold.amountPaise);
      vi.spyOn(scheduling, 'confirmHold').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'Down'),
      );

      await expect(holds.confirmPaid(paymentId)).rejects.toThrow('Down');
      await expect(prisma.refund.count()).resolves.toBe(0);

      await expect(holds.confirmPaid(paymentId)).resolves.toBe('booked');
    });
  });

  it('lists upcoming appointments soonest first, and past ones latest first', async () => {
    const now = Date.now();
    const appointment = (
      appointmentId: string,
      status: HisAppointment['status'],
      startsInMs: number,
      changes: Partial<HisAppointment> = {},
    ): HisAppointment => ({
      appointmentId,
      patientId: asha.hisPatientId,
      doctorId: DOCTOR,
      branchId: 'BR-AMP',
      mode: 'in-person',
      startsAt: new Date(now + startsInMs).toISOString(),
      endsAt: new Date(now + startsInMs + 15 * MINUTE).toISOString(),
      status,
      ...changes,
    });
    vi.spyOn(scheduling, 'listAppointments').mockResolvedValue([
      appointment('later', 'booked', 3 * DAY_MS),
      appointment('cancelled', 'cancelled', 2 * DAY_MS),
      appointment('sooner', 'booked', DAY_MS),
      appointment('seen', 'completed', -9 * DAY_MS, { doctorId: 'DR-GONE' }),
      appointment('now', 'in-consultation', -1),
      appointment('missed', 'no-show', -5 * DAY_MS),
      appointment('forgotten', 'checked-in', -2 * DAY_MS),
      appointment('not-updated', 'booked', -DAY_MS),
    ]);

    const { upcoming, past } = await list(asha);

    const brief = (items: typeof upcoming) =>
      items.map((item) => `${item.appointmentId}: ${item.status}`);
    expect(brief(upcoming)).toEqual(['now: checked-in', 'sooner: confirmed', 'later: confirmed']);
    expect(brief(past)).toEqual([
      'cancelled: cancelled',
      'not-updated: confirmed',
      'forgotten: checked-in',
      'missed: no-show',
      'seen: completed',
    ]);
    expect(past.at(-1)!.doctor).toBeNull();
  });
});
