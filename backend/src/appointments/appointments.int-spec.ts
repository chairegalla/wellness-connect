import { randomUUID } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import {
  alternativesSchema,
  appointmentListSchema,
  appointmentSchema,
  bookingSchema,
  limitReachedSchema,
  slotTakenSchema,
  tooLateSchema,
  type Appointment,
  type AppointmentList,
  type NewBooking,
} from '@wellness/contracts';
import type { Queue } from 'bullmq';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS, startOfIndianDay } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { MockSchedulingAdapter } from '../integrations/mock/mock-scheduling.adapter.js';
import type { MockPaymentGatewayAdapter } from '../integrations/mock/mock-payment-gateway.adapter.js';
import { PortError } from '../integrations/ports/common.js';
import { PaymentGateway } from '../integrations/ports/payment-gateway.port.js';
import {
  SchedulingPort,
  type ConsultationMode,
  type HisAppointment,
  type Slot,
} from '../integrations/ports/scheduling.port.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import { NotificationService } from '../notifications/notification.service.js';
import { TestApi } from '../testing/test-api.js';
import { AppointmentsModule } from './appointments.module.js';
import { CHANGE_QUEUE, ChangeService } from './change.service.js';
import { HOLD_QUEUE, HoldService } from './hold.service.js';
import { HospitalChangeService } from './hospital-change.service.js';
import { NoShowService } from './no-show.service.js';
import { ReminderService } from './reminder.service.js';

const ASHA = { mobile: '+919555500001', dateOfBirth: '1990-01-15' };
const RAVI = { mobile: '+919555500002', dateOfBirth: '1985-06-20' };
const DOCTOR = 'DR-001';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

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
  let changeQueue: Queue;
  let changes: ChangeService;
  let reminders: ReminderService;
  let noShows: NoShowService;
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
    changeQueue = api.app.get(getQueueToken(CHANGE_QUEUE));
    changes = api.app.get(ChangeService);
    reminders = api.app.get(ReminderService);
    noShows = api.app.get(NoShowService);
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

  /** Puts an appointment straight into the mock hospital system. */
  function addToHospital(changes: Partial<HisAppointment> = {}): HisAppointment {
    const startsAt = new Date(Date.now() + 3 * DAY_MS).toISOString();
    const appointment: HisAppointment = {
      appointmentId: randomUUID(),
      patientId: asha.hisPatientId,
      doctorId: DOCTOR,
      branchId: 'BR-AMP',
      mode: 'in-person',
      startsAt,
      endsAt: startsAt,
      status: 'booked',
      ...changes,
    };
    const { appointments } = scheduling as unknown as {
      appointments: Map<string, HisAppointment>;
    };
    appointments.set(appointment.appointmentId, appointment);
    return appointment;
  }

  const startingIn = (ms: number) => ({ startsAt: new Date(Date.now() + ms).toISOString() });
  const cancel = (person: Person, id: string) =>
    api.call('post', `appointments/${id}/cancel`, undefined, person.accessToken, person.profileId);
  const move = (person: Person, id: string, { branchId, slotId }: Slot) => {
    made.add(slotId);
    const body = { branchId, slotId };
    const path = `appointments/${id}/reschedule`;
    return api.call('post', path, body, person.accessToken, person.profileId);
  };

  async function bookNow(person: Person, slot: Slot): Promise<Appointment> {
    return appointmentSchema.parse((await book(person, slot).expect(201)).body.appointment);
  }

  async function bookPaidVideo(person: Person) {
    const slot = await firstFree('video');
    const hold = await holdVideo(person, slot);
    const paymentId = await pay(person, hold.holdId, hold.amountPaise);
    await holds.confirmPaid(paymentId);
    const { appointmentId } = (await list(person)).upcoming[0]!;
    return { appointmentId, slot, paymentId, amountPaise: hold.amountPaise };
  }

  describe('the 2-hour cutoff', () => {
    it.each(['cancel', 'reschedule'])('allows to %s until just before it', async (what) => {
      const { appointmentId } = addToHospital(startingIn(2 * HOUR + MINUTE));
      const answer =
        what === 'cancel'
          ? cancel(asha, appointmentId)
          : move(asha, appointmentId, await firstFree());
      await answer.expect(200);
    });

    it.each(['cancel', 'reschedule'])(
      'refuses to %s after it, with the phone number',
      async (what) => {
        const { appointmentId } = addToHospital(startingIn(2 * HOUR - 1));
        const answer =
          what === 'cancel'
            ? cancel(asha, appointmentId)
            : move(asha, appointmentId, await firstFree());

        const { body } = await answer.expect(409);

        expect(body.code).toBe('TOO_LATE_TO_CHANGE');
        expect(tooLateSchema.parse(body).branchPhone).toMatch(/^\+91/);
        await expect(scheduling.getAppointment(appointmentId)).resolves.toMatchObject({
          status: 'booked',
        });
      },
    );
  });

  describe('moving an appointment', () => {
    it('moves it to the new slot and frees the old one', async () => {
      const [from, to] = await freeSlots();
      const { appointmentId } = await bookNow(asha, from!);

      const { body } = await move(asha, appointmentId, to!).expect(200);

      expect(appointmentSchema.parse(body)).toMatchObject({
        appointmentId,
        status: 'confirmed',
        startsAt: to!.startsAt,
      });
      await expect(isFree(from!)).resolves.toBe(true);
      await expect(isFree(to!)).resolves.toBe(false);
      await expect(
        prisma.auditLog.count({
          where: { entityId: appointmentId, action: 'appointment.rescheduled' },
        }),
      ).resolves.toBe(1);
    });

    it('keeps it where it is when the new slot is taken, also at the last moment', async () => {
      const [from, taken, free] = await freeSlots();
      const { appointmentId } = await bookNow(asha, from!);
      await bookNow(ravi, taken!);

      const first = await move(asha, appointmentId, taken!).expect(409);
      vi.spyOn(scheduling, 'rescheduleAppointment').mockRejectedValueOnce(
        new PortError('CONFLICT', 'Taken'),
      );
      const second = await move(asha, appointmentId, free!).expect(409);

      for (const { body } of [first, second]) {
        expect(body.code).toBe('SLOT_TAKEN');
        expect(slotTakenSchema.parse(body).nextSlots).toHaveLength(5);
      }
      expect((await list(asha)).upcoming[0]!.startsAt).toBe(from!.startsAt);
    });

    it('does not turn a visit into a video consultation, which has another fee', async () => {
      const { appointmentId } = await bookNow(asha, await firstFree());
      await move(asha, appointmentId, await firstFree('video')).expect(409);
    });

    it('does not move a paid appointment to a branch with another fee', async () => {
      const { appointmentId } = await bookNow(asha, await firstFree());
      const now = Date.now();
      const [elsewhere] = await scheduling.listSlots({
        doctorId: DOCTOR,
        branchId: 'BR-BEG',
        from: new Date(now).toISOString(),
        to: new Date(now + 14 * DAY_MS).toISOString(),
      });
      const doctor = (await scheduling.getDoctor(DOCTOR))!;
      const fees = doctor.fees.map((fee) =>
        fee.branchId === 'BR-BEG' ? { ...fee, amountPaise: 1 } : fee,
      );
      vi.spyOn(scheduling, 'getDoctor').mockResolvedValue({ ...doctor, fees });
      const paymentId = await pay(asha, randomUUID(), 60_000);
      await prisma.paymentAttempt.update({ where: { id: paymentId }, data: { appointmentId } });

      const { body } = await move(asha, appointmentId, elsewhere!).expect(409);
      expect(body.code).toBe('FEE_DIFFERS');

      // Nothing was paid, so the patient simply pays the other fee there.
      await prisma.paymentAttempt.delete({ where: { id: paymentId } });
      await move(asha, appointmentId, elsewhere!).expect(200);
    });
  });

  describe('cancelling an appointment', () => {
    it('frees the slot, and refunds nothing when nothing was paid', async () => {
      const slot = await firstFree();
      const { appointmentId } = await bookNow(asha, slot);

      const { body } = await cancel(asha, appointmentId).expect(200);

      expect(appointmentSchema.parse(body)).toMatchObject({ status: 'cancelled', refund: null });
      await expect(isFree(slot)).resolves.toBe(true);
      expect((await list(asha)).past.map((item) => item.appointmentId)).toEqual([appointmentId]);
      await expect(prisma.appointmentReminder.count()).resolves.toBe(0);
    });

    it('refunds a prepaid one in full, once, and shows how far the refund is', async () => {
      const { appointmentId, paymentId, amountPaise } = await bookPaidVideo(asha);

      const { body } = await cancel(asha, appointmentId).expect(200);

      expect(body.refund).toEqual({ amountPaise, status: 'started' });
      const refund = await vi.waitFor(async () => {
        const found = await prisma.refund.findFirstOrThrow();
        expect(found.gatewayRefundId).not.toBeNull();
        return found;
      }, 10_000);
      expect(refund).toMatchObject({ paymentAttemptId: paymentId, amountPaise });

      const again = await cancel(asha, appointmentId).expect(200);
      expect(again.body.refund).toEqual({ amountPaise, status: 'started' });
      await expect(prisma.refund.count()).resolves.toBe(1);

      await prisma.refund.updateMany({ data: { status: 'PROCESSED' } });
      expect((await list(asha)).past[0]!.refund).toEqual({ amountPaise, status: 'processed' });
      await prisma.refund.updateMany({ data: { status: 'FAILED' } });
      expect((await list(asha)).past[0]!.refund).toEqual({ amountPaise, status: 'failed' });
    });

    it('still refunds when the hospital cancelled it but its answer was lost', async () => {
      const { appointmentId } = await bookPaidVideo(asha);
      const cancelAppointment = scheduling.cancelAppointment.bind(scheduling);
      vi.spyOn(scheduling, 'cancelAppointment').mockImplementationOnce(async (id, reason) => {
        await cancelAppointment(id, reason);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await cancel(asha, appointmentId).expect(503);

      await changes.settleStuck();
      await expect(changeQueue.count()).resolves.toBe(0);
      await prisma.refund.updateMany({
        data: { createdAt: new Date(Date.now() - 11 * MINUTE) },
      });
      await changes.settleStuck();

      await vi.waitFor(
        async () => expect((await prisma.refund.findFirstOrThrow()).gatewayRefundId).not.toBeNull(),
        10_000,
      );
    });

    it('refunds nothing when it turns out not to be cancelled', async () => {
      const { appointmentId } = await bookPaidVideo(asha);
      vi.spyOn(scheduling, 'cancelAppointment')
        .mockRejectedValueOnce(new PortError('UNAVAILABLE', 'Down'))
        .mockRejectedValueOnce(new PortError('REJECTED', 'Refused'));
      await cancel(asha, appointmentId).expect(503);
      await expect(prisma.refund.count()).resolves.toBe(1);
      await changes.settle(appointmentId);
      await expect(prisma.refund.count()).resolves.toBe(0);

      const { body } = await cancel(asha, appointmentId).expect(409);

      expect(body.code).toBe('APPOINTMENT_NOT_CHANGEABLE');
      await expect(prisma.refund.count()).resolves.toBe(0);
    });

    it.each(['checked-in', 'completed', 'no-show'] as const)(
      'refuses one that is %s',
      async (status) => {
        const { appointmentId } = addToHospital({ status });
        const { body } = await cancel(asha, appointmentId).expect(409);
        expect(body.code).toBe('APPOINTMENT_NOT_CHANGEABLE');
      },
    );

    it("does not touch or reveal someone else's appointment", async () => {
      const { appointmentId } = addToHospital({ patientId: ravi.hisPatientId });

      const theirs = await cancel(asha, appointmentId).expect(404);
      const unknown = await cancel(asha, 'AP-NONE').expect(404);
      await move(asha, appointmentId, await firstFree()).expect(404);

      expect(theirs.body).toEqual(unknown.body);
      await expect(scheduling.getAppointment(appointmentId)).resolves.toMatchObject({
        status: 'booked',
      });
    });
  });

  describe('reminders', () => {
    const planned = () => prisma.appointmentReminder.findMany({ orderBy: { dueAt: 'asc' } });
    const inbox = () => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } });
    /** Plans the reminders of an appointment, then lets time pass until it starts in `left` ms. */
    async function planAndWait(left: number, changes: Partial<HisAppointment> = {}) {
      const appointment = addToHospital({ ...startingIn(left), ...changes });
      const { appointmentId, startsAt } = appointment;
      await prisma.appointmentReminder.createMany({
        data: [
          { kind: 'DAY_BEFORE' as const, hours: 24 },
          { kind: 'TWO_HOURS_BEFORE' as const, hours: 2 },
        ].map(({ kind, hours }) => ({
          kind,
          appointmentId,
          profileId: asha.profileId,
          dueAt: new Date(Date.parse(startsAt) - hours * HOUR),
        })),
      });
      return appointment;
    }
    async function sendDue() {
      for (const id of await reminders.due()) await reminders.send(id);
    }

    it('are planned 24 and 2 hours ahead, follow a move, and end with a cancellation', async () => {
      const slots = (await freeSlots()).filter(
        ({ startsAt }) => Date.parse(startsAt) > Date.now() + 3 * DAY_MS,
      );
      const dueTimes = (slot: Slot) =>
        [24, 2].map((hours) => new Date(Date.parse(slot.startsAt) - hours * HOUR));
      const { appointmentId } = await bookNow(asha, slots[0]!);
      expect((await planned()).map(({ dueAt }) => dueAt)).toEqual(dueTimes(slots[0]!));

      await move(asha, appointmentId, slots[5]!).expect(200);
      expect((await planned()).map(({ dueAt }) => dueAt)).toEqual(dueTimes(slots[5]!));

      await cancel(asha, appointmentId).expect(200);
      await expect(planned()).resolves.toEqual([]);
    });

    it.each([
      [24 * HOUR + MINUTE, ['DAY_BEFORE', 'TWO_HOURS_BEFORE']],
      [24 * HOUR - MINUTE, ['TWO_HOURS_BEFORE']],
      [2 * HOUR + MINUTE, ['TWO_HOURS_BEFORE']],
      [2 * HOUR - MINUTE, []],
    ])('are planned only if still ahead: %i ms before the start', async (left, kinds) => {
      await reminders.plan(asha.profileId, addToHospital(startingIn(left)));
      expect((await planned()).map(({ kind }) => kind)).toEqual(kinds);
    });

    it('are not sent before they are due', async () => {
      await planAndWait(24 * HOUR + MINUTE);
      await sendDue();
      await expect(inbox()).resolves.toEqual([]);
      await expect(planned()).resolves.toHaveLength(2);
    });

    it('tell the doctor, branch and time, by the job that runs every minute', async () => {
      const { appointmentId, startsAt } = await planAndWait(23 * HOUR);
      const sendPush = vi.spyOn(api.app.get(NotificationService), 'sendPush');

      await changeQueue.add('sweep', {});

      await vi.waitFor(async () => expect(await planned()).toHaveLength(1), 10_000);
      const [message] = await inbox();
      expect(message).toMatchObject({
        accountId: asha.accountId,
        profileId: asha.profileId,
        category: 'APPOINTMENTS',
        title: 'Appointment reminder',
        deepLink: `/appointment?id=${appointmentId}`,
      });
      const inIndia = new Date(Date.parse(startsAt) + 330 * MINUTE);
      const hour = inIndia.getUTCHours() % 12 || 12;
      const minutes = inIndia.toISOString().slice(14, 16);
      expect(message!.body).toContain('Dr. Ananya Rao · Wellness Hospitals - Ameerpet · ');
      const [, day, time] = /, (\d+) .* (\d+:\d\d)\s[ap]m$/.exec(message!.body)!;
      expect(Number(day)).toBe(inIndia.getUTCDate());
      expect(time).toBe([hour, minutes].join(':'));
      expect(sendPush).toHaveBeenCalledTimes(1);
    });

    it('go to every account linked to the person, once', async () => {
      await prisma.profileLink.create({
        data: { accountId: ravi.accountId, profileId: asha.profileId, relationship: 'SPOUSE' },
      });
      await planAndWait(24 * HOUR - MINUTE);

      const [id] = await reminders.due();
      await Promise.all([reminders.send(id!), reminders.send(id!)]);
      await reminders.send(id!);

      const messages = await inbox();
      expect(messages.map(({ accountId }) => accountId).sort()).toEqual(
        [asha.accountId, ravi.accountId].sort(),
      );
      expect(messages.find(({ accountId }) => accountId === ravi.accountId)!.title).toBe(
        'Appointment reminder for a family member',
      );
      expect((await planned()).map(({ kind }) => kind)).toEqual(['TWO_HOURS_BEFORE']);
    });

    it('are not sent for a cancelled appointment', async () => {
      await planAndWait(24 * HOUR - MINUTE, { status: 'cancelled' });
      await sendDue();
      await expect(inbox()).resolves.toEqual([]);
      await expect(planned()).resolves.toEqual([]);
    });

    it('follow a move made by the hospital', async () => {
      const appointment = await planAndWait(24 * HOUR - MINUTE);
      const { startsAt } = addToHospital({ ...appointment, ...startingIn(5 * DAY_MS) });

      await sendDue();

      await expect(inbox()).resolves.toEqual([]);
      expect((await planned())[0]!.dueAt.getTime()).toBe(Date.parse(startsAt) - DAY_MS);
    });

    it.each([
      [HOUR, 1],
      [-MINUTE, 0],
    ])('do not pile up after an outage: %i ms before the start, %i sent', async (left, count) => {
      await planAndWait(left);
      await sendDue();
      await expect(inbox()).resolves.toHaveLength(count);
      await expect(planned()).resolves.toEqual([]);
    });
  });

  const dayOf = ({ startsAt }: { startsAt: string }) => startOfIndianDay(Date.parse(startsAt));
  /** The free slots of each day, for days with at least two. */
  async function slotsByDay(mode?: ConsultationMode): Promise<Slot[][]> {
    const days = new Map<number, Slot[]>();
    for (const slot of await freeSlots(mode)) {
      days.set(dayOf(slot), [...(days.get(dayOf(slot)) ?? []), slot]);
    }
    return [...days.values()].filter((slots) => slots.length > 1);
  }
  /** Appointments with another doctor, on different days. */
  const addOthers = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      addToHospital({ doctorId: 'DR-002', ...startingIn((index + 2) * DAY_MS), ...endingLater }),
    );
  const endingLater = { endsAt: new Date(Date.now() + 30 * DAY_MS).toISOString() };

  describe('booking limits', () => {
    it('refuses a sixth upcoming appointment and lists the five', async () => {
      const others = addOthers(4);
      addToHospital({ ...startingIn(-9 * DAY_MS), status: 'completed' });
      addToHospital({ status: 'cancelled' });
      const [first, second] = await slotsByDay();
      const { appointmentId } = await bookNow(asha, first![0]!);

      const { body } = await book(asha, second![0]!).expect(409);

      expect(body.code).toBe('BOOKING_LIMIT_REACHED');
      const { limit, appointments, heldSlots } = limitReachedSchema.parse(body);
      expect({ limit, heldSlots }).toEqual({ limit: 5, heldSlots: 0 });
      expect(appointments.map((item) => item.appointmentId).sort()).toEqual(
        [appointmentId, ...others.map((item) => item.appointmentId)].sort(),
      );
      const times = appointments.map(({ startsAt }) => Date.parse(startsAt));
      expect(times).toEqual([...times].sort((a, b) => a - b));
      await expect(isFree(second![0]!)).resolves.toBe(true);

      await cancel(asha, others[3]!.appointmentId).expect(200);
      await book(asha, second![0]!).expect(201);
    });

    it('counts a slot held for payment, until its time is up', async () => {
      addOthers(4);
      const { holdId } = await holdVideo(asha, await firstFree('video'));
      const slot = (await slotsByDay()).at(-1)![0]!;

      const { body } = await book(asha, slot).expect(409);
      expect(body).toMatchObject({ code: 'BOOKING_LIMIT_REACHED', heldSlots: 1 });

      await runOut(holdId);
      await book(asha, slot).expect(201);
    });

    it('does not count for anyone else', async () => {
      addOthers(5);
      await book(ravi, await firstFree()).expect(201);
    });

    it('refuses a second appointment with the same doctor on the same day', async () => {
      const [day, nextDay] = await slotsByDay();
      const { appointmentId } = await bookNow(asha, day![0]!);

      const { body } = await book(asha, day![1]!).expect(409);

      expect(body.code).toBe('DOCTOR_DAY_LIMIT_REACHED');
      const { limit, appointments } = limitReachedSchema.parse(body);
      expect(limit).toBe(1);
      expect(appointments.map((item) => item.appointmentId)).toEqual([appointmentId]);
      await book(asha, nextDay![0]!).expect(201);
    });

    it('allows another doctor on the same day', async () => {
      const slot = await firstFree();
      addToHospital({ doctorId: 'DR-002', startsAt: slot.startsAt, endsAt: slot.endsAt });
      await book(asha, slot).expect(201);
    });

    it('holds when two bookings arrive at the same moment', async () => {
      const [day, nextDay, lastDay] = await slotsByDay();
      const sameDay = [day![0]!, day![1]!];
      const first = await Promise.all(sameDay.map((slot) => book(asha, slot)));
      expect(first.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(first.find(({ status }) => status === 409)!.body.code).toBe(
        'DOCTOR_DAY_LIMIT_REACHED',
      );
      const refused = sameDay[first.findIndex(({ status }) => status === 409)]!;
      await expect(isFree(refused)).resolves.toBe(true);

      addOthers(3);
      const last = await Promise.all([nextDay![0]!, lastDay![0]!].map((slot) => book(asha, slot)));
      expect(last.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect((await list(asha)).upcoming).toHaveLength(5);
    });

    it('counts a booking whose answer was lost only once', async () => {
      addOthers(3);
      const [day, nextDay] = await slotsByDay();
      const confirmHold = scheduling.confirmHold.bind(scheduling);
      vi.spyOn(scheduling, 'confirmHold').mockImplementationOnce(async (holdId) => {
        await confirmHold(holdId);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await book(asha, day![0]!).expect(503);

      await book(asha, nextDay![0]!).expect(201);
    });

    it('lets the patient choose another time instead of an unpaid one', async () => {
      const day = (await slotsByDay('video'))[0]!;
      const first = await holdVideo(asha, day[0]!);

      const second = await holdVideo(asha, day[1]!);

      expect((await rowOf(first.holdId)).status).toBe('RELEASED');
      await expect(isFree(day[0]!)).resolves.toBe(true);

      // But not once the payment has begun.
      const paymentId = await pay(asha, second.holdId, second.amountPaise);
      await prisma.paymentAttempt.update({ where: { id: paymentId }, data: { status: 'PENDING' } });
      const { body } = await book(asha, day[0]!).expect(409);
      expect(body).toMatchObject({ code: 'DOCTOR_DAY_LIMIT_REACHED', heldSlots: 1 });
      expect((await rowOf(second.holdId)).status).toBe('HELD');
    });

    it('applies to a move to another day, but not within the same day', async () => {
      const [day, nextDay] = await slotsByDay();
      const { appointmentId } = await bookNow(asha, day![0]!);
      const other = await bookNow(asha, nextDay![0]!);

      const { body } = await move(asha, appointmentId, nextDay![1]!).expect(409);
      expect(body.code).toBe('DOCTOR_DAY_LIMIT_REACHED');
      expect(limitReachedSchema.parse(body).appointments[0]!.appointmentId).toBe(
        other.appointmentId,
      );

      await move(asha, appointmentId, day![1]!).expect(200);
    });
  });

  describe('paying for a visit in person', () => {
    const payNow = { payment: 'now' as const };

    async function holdVisit(slot: Slot) {
      const booking = bookingSchema.parse((await book(asha, slot, payNow).expect(201)).body);
      if (booking.status !== 'awaiting-payment') throw new Error('Expected a hold');
      return booking;
    }

    it('"Pay now" books it once it is paid for, and a cancellation refunds it', async () => {
      const hold = await holdVisit(await firstFree());
      expect(hold.amountPaise).toBe(60_000);
      expect((await list(asha)).upcoming).toEqual([]);

      await holds.confirmPaid(await pay(asha, hold.holdId, hold.amountPaise));

      const [visit] = (await list(asha)).upcoming;
      expect(visit).toMatchObject({ status: 'confirmed', mode: 'in-person' });
      const { body } = await cancel(asha, visit!.appointmentId).expect(200);
      expect(body.refund).toEqual({ amountPaise: 60_000, status: 'started' });
    });

    it('"Pay now" frees the slot when it is not paid for in time', async () => {
      const slot = await firstFree();
      const { holdId } = await holdVisit(slot);
      await runOut(holdId);

      await holds.release(holdId);

      await expect(isFree(slot)).resolves.toBe(true);
      expect((await list(asha)).upcoming).toEqual([]);
    });

    it('can change to "Pay at branch", and a late payment still counts', async () => {
      const slot = await firstFree();
      const hold = await holdVisit(slot);

      const { body } = await book(asha, slot, { payment: 'at-branch' }).expect(201);
      expect(body).toMatchObject({ status: 'booked', feeDuePaise: 60_000 });

      const paymentId = await pay(asha, hold.holdId, hold.amountPaise);
      await expect(holds.confirmPaid(paymentId)).resolves.toBe('booked');
      await expect(
        prisma.paymentAttempt.findUniqueOrThrow({ where: { id: paymentId } }),
      ).resolves.toMatchObject({ appointmentId: body.appointment.appointmentId });
    });

    it('is not a way around paying for a video consultation', async () => {
      const slot = await firstFree('video');
      for (const changes of [{}, { mode: 'in-person' as const }]) {
        const { body } = await book(asha, slot, { payment: 'at-branch', ...changes });
        if (body.status !== 'awaiting-payment') throw new Error('Expected a hold');
      }
    });

    it('books at once when there is no fee to pay', async () => {
      const doctor = (await scheduling.getDoctor(DOCTOR))!;
      vi.spyOn(scheduling, 'getDoctor').mockResolvedValue({ ...doctor, fees: [] });
      const { body } = await book(asha, await firstFree(), payNow).expect(201);
      expect(body).toMatchObject({ status: 'booked', feeDuePaise: null });
    });
  });

  it('shows the queue number while the patient is checked in', async () => {
    const times = { ...startingIn(MINUTE), ...endingLater, queueNumber: 12 };
    const { appointmentId } = addToHospital(times);
    const queueNumber = async () => {
      const { upcoming, past } = await list(asha);
      const [{ status, queueNumber } = {} as Appointment] = [...upcoming, ...past];
      return [status, queueNumber];
    };
    await expect(queueNumber()).resolves.toEqual(['confirmed', null]);
    addToHospital({ ...times, appointmentId, status: 'checked-in' });
    await expect(queueNumber()).resolves.toEqual(['checked-in', 12]);
    addToHospital({ ...times, appointmentId, status: 'completed' });
    await expect(queueNumber()).resolves.toEqual(['completed', null]);
  });

  describe('no-show', () => {
    const inbox = () => prisma.notification.findMany();
    const statusOf = async (id: string) => (await scheduling.getAppointment(id))!.status;
    /** A paid video consultation that started this long ago, and only the doctor has joined. */
    async function missedVideo(ago = 30 * MINUTE + 1) {
      const { appointmentId } = await bookPaidVideo(asha);
      const { startsAt } = startingIn(-ago);
      const appointment = addToHospital({
        ...(await scheduling.getAppointment(appointmentId))!,
        startsAt,
        endsAt: startsAt,
      });
      await noShows.plan(asha.profileId, appointment);
      await prisma.videoVisit.updateMany({
        where: { startsAt: new Date(startsAt) },
        data: { doctorJoinedAt: new Date() },
      });
      return appointment;
    }

    it('is planned for when the join window of a video consultation closes', async () => {
      const visit = await bookNow(ravi, await firstFree());
      const { appointmentId, slot } = await bookPaidVideo(asha);
      const checks = () => prisma.videoNoShowCheck.findMany();
      const closing = ({ startsAt }: Slot) => new Date(Date.parse(startsAt) + 30 * MINUTE);

      expect(visit.mode).toBe('in-person');
      await expect(checks()).resolves.toEqual([
        { appointmentId, profileId: asha.profileId, dueAt: closing(slot) },
      ]);

      const later = (await slotsByDay('video')).at(-1)![0]!;
      await move(asha, appointmentId, later).expect(200);
      expect((await checks())[0]!.dueAt).toEqual(closing(later));

      await cancel(asha, appointmentId).expect(200);
      await expect(checks()).resolves.toEqual([]);
    });

    it('is marked by the job, which tells the patient and keeps the fee', async () => {
      const { appointmentId } = await missedVideo();

      await changeQueue.add('sweep', {});

      await vi.waitFor(async () => expect(await inbox()).toHaveLength(1), 10_000);
      await expect(statusOf(appointmentId)).resolves.toBe('no-show');
      const [message] = await inbox();
      expect(message).toMatchObject({
        accountId: asha.accountId,
        profileId: asha.profileId,
        title: 'Missed video consultation',
        deepLink: `/appointment?id=${appointmentId}`,
      });
      expect(message!.body).toContain('The fee is not refunded.');
      expect((await list(asha)).past[0]).toMatchObject({ status: 'no-show', refund: null });
      const { body } = await cancel(asha, appointmentId).expect(409);
      expect(body.code).toBe('APPOINTMENT_NOT_CHANGEABLE');
      await expect(prisma.refund.count()).resolves.toBe(0);
      await expect(
        prisma.auditLog.count({
          where: { entityId: appointmentId, action: 'appointment.no_show' },
        }),
      ).resolves.toBe(1);
    });

    it('is not marked while the patient can still join', async () => {
      const { appointmentId } = await missedVideo(30 * MINUTE - 5_000);
      await expect(noShows.due()).resolves.toEqual([]);
      await noShows.check(appointmentId);
      await expect(statusOf(appointmentId)).resolves.toBe('booked');
    });

    it('is not marked when the patient has joined', async () => {
      const { appointmentId } = await missedVideo();
      await noShows.drop(appointmentId);
      await noShows.check(appointmentId);
      await expect(statusOf(appointmentId)).resolves.toBe('booked');
    });

    it('is not marked when the doctor has not joined either', async () => {
      const { appointmentId } = await missedVideo();
      await prisma.videoVisit.updateMany({ data: { doctorJoinedAt: null } });
      await noShows.check(appointmentId);
      await expect(statusOf(appointmentId)).resolves.toBe('booked');
      await expect(noShows.due()).resolves.toEqual([]);
    });

    it.each(['in-consultation', 'completed', 'cancelled'] as const)(
      'is not marked when the hospital says %s',
      async (status) => {
        const appointment = await missedVideo();
        addToHospital({ ...appointment, status });
        await noShows.check(appointment.appointmentId);
        await expect(statusOf(appointment.appointmentId)).resolves.toBe(status);
        await expect(inbox()).resolves.toEqual([]);
        await expect(noShows.due()).resolves.toEqual([]);
      },
    );

    it('follows a move made by the hospital', async () => {
      const appointment = await missedVideo();
      const { startsAt } = addToHospital({ ...appointment, ...startingIn(DAY_MS) });

      await noShows.check(appointment.appointmentId);

      await expect(statusOf(appointment.appointmentId)).resolves.toBe('booked');
      const { dueAt } = await prisma.videoNoShowCheck.findFirstOrThrow();
      expect(dueAt.getTime()).toBe(Date.parse(startsAt) + 30 * MINUTE);
    });

    it('is told once, also when the answer from the hospital was lost', async () => {
      const { appointmentId } = await missedVideo();
      const markNoShow = scheduling.markNoShow.bind(scheduling);
      vi.spyOn(scheduling, 'markNoShow').mockImplementationOnce(async (id) => {
        await markNoShow(id);
        throw new PortError('UNAVAILABLE', 'No answer');
      });
      await expect(noShows.check(appointmentId)).rejects.toThrow('No answer');
      await expect(inbox()).resolves.toEqual([]);

      await Promise.all([noShows.check(appointmentId), noShows.check(appointmentId)]);

      await expect(inbox()).resolves.toHaveLength(1);
    });

    it('of a paid visit in person comes from the hospital, without a refund', async () => {
      const visit = addToHospital({ ...startingIn(-HOUR), status: 'no-show' });
      const paymentId = await pay(asha, randomUUID(), 60_000);
      const { appointmentId } = visit;
      await prisma.paymentAttempt.update({ where: { id: paymentId }, data: { appointmentId } });

      expect((await list(asha)).past[0]).toMatchObject({ status: 'no-show', refund: null });
      await cancel(asha, appointmentId).expect(409);
      await expect(prisma.refund.count()).resolves.toBe(0);
    });
  });

  describe('changes made by the hospital', () => {
    let hospital: MockSchedulingAdapter;
    let hospitalChanges: HospitalChangeService;

    beforeAll(() => {
      hospital = scheduling as unknown as MockSchedulingAdapter;
      hospitalChanges = api.app.get(HospitalChangeService);
    });
    beforeEach(() => void (api.texts.length = 0));

    const inbox = () => prisma.notification.findMany({ orderBy: { createdAt: 'asc' } });
    const rows = () => prisma.hospitalChange.findMany();
    const at = (ms: number) => {
      const { startsAt } = startingIn(ms);
      return { startsAt, endsAt: new Date(Date.parse(startsAt) + 15 * MINUTE).toISOString() };
    };
    const accept = (person: Person, id: string, startsAt: string) =>
      api.call(
        'post',
        `appointments/${id}/accept`,
        { startsAt },
        person.accessToken,
        person.profileId,
      );

    it('a cancellation is told by push and SMS, and refunded in full', async () => {
      const { appointmentId, amountPaise } = await bookPaidVideo(asha);
      const sendPush = vi.spyOn(api.app.get(NotificationService), 'sendPush');
      hospital.simulateHospitalCancel(appointmentId);

      await changeQueue.add('sweep', {});

      await vi.waitFor(async () => {
        expect((await rows())[0]?.textedAt).toBeTruthy();
        expect((await prisma.refund.findFirst())?.gatewayRefundId).toBeTruthy();
      }, 10_000);
      const [message] = await inbox();
      expect(message).toMatchObject({
        accountId: asha.accountId,
        profileId: asha.profileId,
        title: 'Appointment cancelled by the hospital',
        deepLink: `/appointment?id=${appointmentId}`,
      });
      expect(message!.body).toContain('Dr. Ananya Rao');
      expect(message!.body).toContain('The doctor is not available');
      expect(sendPush).toHaveBeenCalledTimes(1);
      expect(api.texts).toEqual([
        expect.objectContaining({
          mobile: ASHA.mobile,
          template: 'appointment-cancelled',
          values: expect.objectContaining({ doctor: 'Dr. Ananya Rao' }),
        }),
      ]);
      expect((await list(asha)).past[0]).toMatchObject({
        status: 'cancelled',
        hospitalChange: { kind: 'cancelled', reason: 'doctor-unavailable' },
        refund: { amountPaise },
      });
      await expect(prisma.appointmentReminder.count()).resolves.toBe(0);
      await expect(prisma.videoNoShowCheck.count()).resolves.toBe(0);
    });

    it('is told and refunded once, however often the sync runs', async () => {
      const { appointmentId } = await bookPaidVideo(asha);
      hospital.simulateHospitalCancel(appointmentId);

      await Promise.all([hospitalChanges.sync(), hospitalChanges.sync()]);
      await hospitalChanges.sync();

      await expect(inbox()).resolves.toHaveLength(1);
      await expect(prisma.refund.count()).resolves.toBe(1);
    });

    it('is not a message when the patient cancelled or moved it', async () => {
      const [first, second] = await slotsByDay();
      const { appointmentId } = await bookNow(asha, first![0]!);
      await move(asha, appointmentId, second![0]!).expect(200);
      await hospitalChanges.sync();
      await cancel(asha, appointmentId).expect(200);
      await hospitalChanges.sync();

      await expect(inbox()).resolves.toEqual([]);
      expect(api.texts).toEqual([]);
      expect((await list(asha)).past[0]!.hospitalChange).toBeNull();
    });

    it('goes to every account linked to the person', async () => {
      await prisma.profileLink.create({
        data: { accountId: ravi.accountId, profileId: asha.profileId, relationship: 'SPOUSE' },
      });
      const { appointmentId } = await bookNow(asha, await firstFree());
      hospital.simulateHospitalCancel(appointmentId, 'branch-closed');

      await hospitalChanges.sync();

      expect((await inbox()).map(({ title }) => title).sort()).toEqual([
        'Appointment cancelled by the hospital',
        'Appointment cancelled by the hospital for a family member',
      ]);
      expect(api.texts.map(({ mobile }) => mobile).sort()).toEqual([ASHA.mobile, RAVI.mobile]);
    });

    it('sends the text later when the SMS service is down, without a second message', async () => {
      const { appointmentId } = await bookNow(asha, await firstFree());
      hospital.simulateHospitalCancel(appointmentId);
      vi.spyOn(api.app.get(SmsSender), 'send').mockRejectedValueOnce(
        new PortError('UNAVAILABLE', 'Down'),
      );
      await expect(hospitalChanges.sync()).rejects.toThrow('still to be handled');
      expect(api.texts).toEqual([]);

      await hospitalChanges.sync();

      expect(api.texts).toHaveLength(1);
      await expect(inbox()).resolves.toHaveLength(1);
    });

    it('one that cannot be handled does not hold up the others, and is tried again', async () => {
      const days = await slotsByDay();
      const first = await bookNow(asha, days[0]![0]!);
      const second = await bookNow(asha, days[1]![0]!);
      hospital.simulateHospitalCancel(first.appointmentId);
      hospital.simulateHospitalCancel(second.appointmentId);
      vi.spyOn(changes, 'refundCancelled').mockRejectedValueOnce(new Error('Broken'));

      await expect(hospitalChanges.sync()).rejects.toThrow('1 appointment changes');
      await expect(inbox()).resolves.toHaveLength(1);
      await expect(prisma.syncPosition.count({ where: { name: 'appointments' } })).resolves.toBe(0);

      await hospitalChanges.sync();
      await expect(inbox()).resolves.toHaveLength(2);
    });

    it('a move asks the patient to accept, and the reminders follow', async () => {
      const { appointmentId } = await bookNow(asha, (await slotsByDay()).at(-1)![0]!);
      const { startsAt } = hospital.simulateHospitalMove(appointmentId, at(4 * DAY_MS));

      await hospitalChanges.sync();

      const [message] = await inbox();
      expect(message!.title).toBe('Appointment moved by the hospital');
      expect(message!.body).toContain('Please accept the new time');
      expect(api.texts[0]).toMatchObject({ template: 'appointment-moved' });
      const due = await prisma.appointmentReminder.findMany({ orderBy: { dueAt: 'asc' } });
      expect(due.map(({ dueAt }) => dueAt.getTime())).toEqual(
        [24, 2].map((hours) => Date.parse(startsAt) - hours * HOUR),
      );
      expect((await list(asha)).upcoming[0]!.hospitalChange).toEqual({
        kind: 'moved',
        reason: 'doctor-unavailable',
      });

      const { body } = await accept(asha, appointmentId, startsAt).expect(200);

      expect(appointmentSchema.parse(body).hospitalChange).toBeNull();
      expect((await list(asha)).upcoming[0]!.hospitalChange).toBeNull();
      await accept(asha, appointmentId, startsAt).expect(200);
      await expect(
        prisma.auditLog.count({
          where: { entityId: appointmentId, action: 'appointment.move_accepted' },
        }),
      ).resolves.toBe(1);
    });

    it('a moved one can be cancelled with a full refund after the 2-hour cutoff', async () => {
      const { appointmentId, amountPaise } = await bookPaidVideo(asha);
      hospital.simulateHospitalMove(appointmentId, at(HOUR));

      const { body } = await cancel(asha, appointmentId).expect(200);

      expect(body).toMatchObject({ status: 'cancelled', refund: { amountPaise } });
    });

    it('but not once the patient has accepted, or it has started', async () => {
      const { appointmentId } = await bookNow(asha, await firstFree());
      const { startsAt } = hospital.simulateHospitalMove(appointmentId, at(HOUR));
      await accept(asha, appointmentId, startsAt).expect(200);
      expect((await cancel(asha, appointmentId).expect(409)).body.code).toBe('TOO_LATE_TO_CHANGE');

      hospital.simulateHospitalMove(appointmentId, at(-MINUTE));
      await cancel(asha, appointmentId).expect(409);
    });

    it('never accepts a time the patient has not seen', async () => {
      const { appointmentId, startsAt: original } = await bookNow(asha, await firstFree());
      await accept(asha, appointmentId, original).expect(409);
      const { startsAt } = hospital.simulateHospitalMove(appointmentId, at(3 * DAY_MS));
      hospital.simulateHospitalMove(appointmentId, at(5 * DAY_MS));

      const { body } = await accept(asha, appointmentId, startsAt).expect(409);

      expect(body.code).toBe('APPOINTMENT_CHANGED');
      expect((await list(asha)).upcoming[0]!.hospitalChange?.kind).toBe('moved');
      await accept(ravi, appointmentId, startsAt).expect(404);
    });

    it('choosing another time answers a move too', async () => {
      const { appointmentId } = await bookNow(asha, await firstFree());
      hospital.simulateHospitalMove(appointmentId, at(3 * DAY_MS));

      const { body } = await move(asha, appointmentId, (await slotsByDay()).at(-1)![0]!).expect(
        200,
      );

      expect(body.hospitalChange).toBeNull();
      await hospitalChanges.sync();
      await expect(inbox()).resolves.toEqual([]);
    });

    it('plans reminders for appointments booked outside the app, also from before', async () => {
      const before = addToHospital({ ...at(3 * DAY_MS) });
      await hospitalChanges.sync();
      const appointments = async () =>
        (await prisma.appointmentReminder.findMany()).map(({ appointmentId }) => appointmentId);
      await expect(appointments()).resolves.toEqual([before.appointmentId, before.appointmentId]);

      // Later, when the patient is no longer new.
      await prisma.profile.updateMany({ data: { createdAt: new Date(Date.now() - DAY_MS) } });
      const slot = (await slotsByDay()).at(-1)![0]!;
      made.add(slot.slotId);
      const { holdId } = await scheduling.holdSlot(slot.slotId, ravi.hisPatientId);
      const { appointmentId } = await scheduling.confirmHold(holdId);
      await hospitalChanges.sync();

      expect((await appointments()).filter((id) => id === appointmentId)).toHaveLength(2);
      await expect(inbox()).resolves.toEqual([]);
    });

    it('does not tell a new patient about changes from before they joined', async () => {
      const changedAt = new Date(Date.now() - HOUR).toISOString();
      addToHospital({
        status: 'cancelled',
        hospitalChange: { kind: 'cancelled', reason: 'other', changedAt },
      });
      await hospitalChanges.sync();
      await expect(inbox()).resolves.toEqual([]);
    });

    it('suggests other times: the same doctor, and others of the specialty', async () => {
      const { appointmentId } = await bookNow(asha, await firstFree());
      hospital.simulateHospitalCancel(appointmentId);
      const path = `appointments/${appointmentId}/alternatives`;
      const ask = (person: Person) =>
        api.call('get', path, undefined, person.accessToken, person.profileId);

      const { sameDoctor, otherDoctors } = alternativesSchema.parse(
        (await ask(asha).expect(200)).body,
      );

      expect(sameDoctor).toHaveLength(5);
      for (const slot of sameDoctor) {
        expect(slot).toMatchObject({ branchId: 'BR-AMP', mode: 'in-person' });
      }
      expect(otherDoctors.length).toBeGreaterThan(0);
      for (const { doctor, nextSlot } of otherDoctors) {
        expect(doctor.doctorId).not.toBe(DOCTOR);
        expect(doctor.specialty).toBe('General Medicine');
        expect(nextSlot.mode).toBe('in-person');
      }
      await ask(ravi).expect(404);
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
