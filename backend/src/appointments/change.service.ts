import { InjectQueue } from '@nestjs/bullmq';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { isInTimeToChange } from '../config/change-cutoff.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { RefundService } from '../payments/refund.service.js';
import { AppointmentListService, type AppointmentDetails } from './appointment-list.service.js';
import { LimitReachedError, LimitService } from './limit.service.js';
import { NoShowService } from './no-show.service.js';
import { ReminderService } from './reminder.service.js';
import { SlotService } from './slot.service.js';

export const CHANGE_QUEUE = 'appointment-changes';
const REASON = 'Cancelled by the patient';
const BATCH_PREFIX = 'cancel:';
/** Long enough for any cancellation that is still running to have finished. */
const STUCK_AFTER_MS = 10 * 60_000;

/**
 * Moving and cancelling appointments, until 2 hours before they start. One that the hospital moved
 * can be cancelled until it starts, unless the patient has accepted the new time.
 */
@Injectable()
export class ChangeService {
  private readonly logger = new Logger(ChangeService.name);

  constructor(
    @InjectQueue(CHANGE_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly refunds: RefundService,
    private readonly slots: SlotService,
    private readonly limits: LimitService,
    private readonly reminders: ReminderService,
    private readonly noShows: NoShowService,
    private readonly appointments: AppointmentListService,
  ) {}

  /** Moves it to another slot of the same doctor and consultation type. */
  async reschedule(
    accountId: string,
    profileId: string,
    appointmentId: string,
    { branchId, slotId }: { branchId: string; slotId: string },
  ): Promise<AppointmentDetails> {
    const appointment = await this.ownAppointment(profileId, appointmentId);
    await this.requireChangeable(appointment);
    const { doctorId, mode } = appointment;
    const place = { doctorId, branchId, mode };
    const slot = await this.slots.findFree(place, slotId);
    if (!slot) throw await this.slots.takenError(place, slotId);
    await this.requireRoomOnDay(profileId, appointment, slot.startsAt);
    if (branchId !== appointment.branchId) await this.requireSameFee(appointment, branchId);

    const moved = await this.scheduling
      .rescheduleAppointment(appointmentId, slotId)
      .catch((error: unknown) => {
        if (error instanceof PortError && error.code === 'CONFLICT') return null;
        throw error;
      });
    if (!moved) throw await this.slots.takenError(place, slotId);
    await this.prisma.$transaction(async (tx) => {
      await this.reminders.plan(profileId, moved, tx);
      await this.noShows.plan(profileId, moved, tx);
      await this.answerMove(profileId, moved, tx);
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'appointment.rescheduled',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
    });
    return this.details(moved);
  }

  /**
   * Cancels it and refunds in full whatever was paid. The refund is recorded first and sent by a
   * job, so that it is neither lost nor able to hold up the cancellation. Safe to repeat.
   */
  async cancel(
    accountId: string,
    profileId: string,
    appointmentId: string,
  ): Promise<AppointmentDetails> {
    const appointment = await this.ownAppointment(profileId, appointmentId);
    if (appointment.status === 'cancelled') return this.details(appointment);
    const moves = await this.appointments.unansweredMoves([appointment]);
    const isOpenMove = moves.size > 0 && Date.parse(appointment.startsAt) > Date.now();
    if (!isOpenMove) await this.requireChangeable(appointment);

    const batch = BATCH_PREFIX + appointmentId;
    const item = { type: 'appointment' as const, id: appointmentId };
    await this.refunds.prepare(batch, item, REASON);
    let cancelled: HisAppointment;
    try {
      cancelled = await this.scheduling.cancelAppointment(appointmentId, REASON);
    } catch (error) {
      // Without an answer it may be cancelled all the same: the sweep settles the refund later.
      if (!(error instanceof PortError) || error.code === 'UNAVAILABLE') throw error;
      await this.refunds.discard(batch, [item]);
      throw notChangeable();
    }
    await this.prisma.$transaction(async (tx) => {
      await this.reminders.drop(appointmentId, tx);
      await this.noShows.drop(appointmentId, tx);
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'appointment.cancelled',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
    });
    this.settleSoon(appointmentId);
    return this.details(cancelled);
  }

  /** Refunds in full what was paid for an appointment that the hospital cancelled. */
  async refundCancelled(appointmentId: string): Promise<void> {
    const item = { type: 'appointment' as const, id: appointmentId };
    await this.refunds.prepare(BATCH_PREFIX + appointmentId, item, 'Cancelled by the hospital');
    this.settleSoon(appointmentId);
  }

  /**
   * Saves that the patient has accepted the time the hospital chose, or has chosen another one.
   * Returns whether that is new. Does nothing for an appointment the hospital has not moved.
   */
  async answerMove(
    profileId: string,
    { appointmentId, hospitalChange }: HisAppointment,
    tx: Prisma.TransactionClient,
  ): Promise<boolean> {
    if (hospitalChange?.kind !== 'moved') return false;
    const changedAt = new Date(hospitalChange.changedAt);
    // The row is missing when the patient answers before our own sync has seen the move.
    await tx.hospitalChange.createMany({
      data: [{ appointmentId, changedAt, profileId, kind: 'MOVED' }],
      skipDuplicates: true,
    });
    const { count } = await tx.hospitalChange.updateMany({
      where: { appointmentId, changedAt, answeredAt: null },
      data: { answeredAt: new Date() },
    });
    return count > 0;
  }

  /** Sends the refund of a cancellation, or drops it if the appointment was not cancelled. */
  async settle(appointmentId: string): Promise<void> {
    const batch = BATCH_PREFIX + appointmentId;
    const appointment = await this.scheduling.getAppointment(appointmentId);
    const item = { type: 'appointment' as const, id: appointmentId };
    if (appointment?.status !== 'cancelled') return this.refunds.discard(batch, [item]);
    // Again, for a payment that arrived while the appointment was being cancelled.
    await this.refunds.prepare(batch, item, REASON);
    await this.refunds.send(batch);
  }

  /** Settles the refunds whose job was lost, or whose cancellation got no answer. */
  async settleStuck(): Promise<void> {
    const before = new Date(Date.now() - STUCK_AFTER_MS);
    for (const batch of await this.refunds.unsentBatches(BATCH_PREFIX, before)) {
      await this.addSettleJob(batch.slice(BATCH_PREFIX.length));
    }
  }

  /** Not awaited: the sweep sends what is missed here. */
  private settleSoon(appointmentId: string): void {
    this.addSettleJob(appointmentId).catch((error: unknown) => {
      this.logger.error({ err: error }, 'Could not queue a refund');
    });
  }

  private async addSettleJob(appointmentId: string): Promise<void> {
    const deduplication = { id: `settle-${appointmentId}` };
    await this.queue.add('settle', { appointmentId }, { deduplication });
  }

  /** The same answer whether it does not exist or is someone else's. */
  async ownAppointment(profileId: string, appointmentId: string): Promise<HisAppointment> {
    const [profile, appointment] = await Promise.all([
      this.prisma.profile.findUniqueOrThrow({ where: { id: profileId } }),
      this.scheduling.getAppointment(appointmentId),
    ]);
    if (appointment?.patientId !== profile.hisPatientId) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        'APPOINTMENT_NOT_FOUND',
        'This appointment was not found.',
      );
    }
    return appointment;
  }

  private async requireChangeable({ status, startsAt, branchId }: HisAppointment): Promise<void> {
    if (status !== 'booked') throw notChangeable();
    if (isInTimeToChange(startsAt, Date.now())) return;
    const branches = await this.scheduling.listBranches();
    throw apiError(
      HttpStatus.CONFLICT,
      'TOO_LATE_TO_CHANGE',
      'Less than 2 hours are left. Please call the branch.',
      { branchPhone: branches.find((branch) => branch.branchId === branchId)?.phone ?? null },
    );
  }

  private async requireRoomOnDay(
    profileId: string,
    appointment: HisAppointment,
    startsAt: string,
  ): Promise<void> {
    const known = await this.limits.read(appointment.patientId);
    try {
      await this.limits.requireRoomToMove(profileId, known, appointment, startsAt);
    } catch (error) {
      throw error instanceof LimitReachedError ? await this.limits.describe(error) : error;
    }
  }

  /** A payment stays as it is, so a paid appointment cannot move to a branch with another fee. */
  private async requireSameFee(
    { appointmentId, doctorId, branchId, mode }: HisAppointment,
    newBranchId: string,
  ): Promise<void> {
    const paid = await this.prisma.paymentAttempt.count({
      where: { purpose: 'APPOINTMENT', appointmentId, status: 'PAID' },
    });
    if (paid === 0) return;
    const doctor = await this.scheduling.getDoctor(doctorId);
    const feeAt = (id: string) =>
      doctor?.fees.find((fee) => fee.branchId === id && fee.mode === mode)?.amountPaise;
    if (feeAt(branchId) === feeAt(newBranchId)) return;
    throw apiError(
      HttpStatus.CONFLICT,
      'FEE_DIFFERS',
      'The fee at this branch is different. Please cancel and book again.',
    );
  }

  private async details(appointment: HisAppointment): Promise<AppointmentDetails> {
    return (await this.appointments.describe([appointment]))[0]!;
  }
}

function notChangeable() {
  return apiError(
    HttpStatus.CONFLICT,
    'APPOINTMENT_NOT_CHANGEABLE',
    'This appointment can no longer be changed.',
  );
}
