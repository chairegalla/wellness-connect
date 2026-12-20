import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service.js';
import { startOfIndianDay, DAY_MS } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AppointmentHold, Prisma } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { RefundService } from '../payments/refund.service.js';
import { NoShowService } from './no-show.service.js';
import { ReminderService } from './reminder.service.js';

export const HOLD_QUEUE = 'appointment-holds';
const HOLD_MS = 10 * 60_000;

export interface NewHold {
  accountId: string;
  profileId: string;
  hisPatientId: string;
  slotId: string;
  doctorId: string;
  isVideo: boolean;
  startsAt: Date;
  branchId: string;
  /** Null when nothing has to be paid before the booking is confirmed. */
  prepayPaise: number | null;
}

/**
 * Slots reserved in the hospital system, from the patient's choice until the booking is confirmed
 * or the slot is free again. The hospital system decides who has a slot. Our own row only follows
 * it, so every step can be repeated, and a confirmation and a release can safely meet.
 */
@Injectable()
export class HoldService {
  private readonly logger = new Logger(HoldService.name);

  constructor(
    @InjectQueue(HOLD_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly refunds: RefundService,
    private readonly reminders: ReminderService,
    private readonly noShows: NoShowService,
  ) {}

  /**
   * Reserves the slot for 10 minutes. Returns null if someone else has it. If `check` throws, the
   * slot is free again. No two checks for the same person run at the same time.
   */
  async hold(
    { hisPatientId, ...details }: NewHold,
    check: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<AppointmentHold | null> {
    const reserved = await this.scheduling.holdSlot(details.slotId, hisPatientId).catch(ifTaken);
    if (!reserved) return null;
    const expiresAt = new Date(Math.min(Date.parse(reserved.expiresAt), Date.now() + HOLD_MS));
    let hold: AppointmentHold;
    try {
      hold = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT "id" FROM "profiles" WHERE "id" = ${details.profileId}::uuid FOR NO KEY UPDATE`;
        await check(tx);
        return tx.appointmentHold.create({
          data: { ...details, hisHoldId: reserved.holdId, expiresAt },
        });
      });
    } catch (error) {
      // Nothing would release it later, as there is no row.
      await this.scheduling.releaseHold(reserved.holdId).catch(() => undefined);
      throw error;
    }
    // Not awaited: the sweep releases what is missed here.
    this.addReleaseJob(hold).catch((error: unknown) => {
      this.logger.error({ holdId: hold.id, err: error }, 'Could not queue the release of a slot');
    });
    return hold;
  }

  /** Books the held slot. Returns null if the hold has been lost. */
  async confirm(hold: AppointmentHold): Promise<HisAppointment | null> {
    const { id, accountId, profileId } = hold;
    const appointment = await this.scheduling.confirmHold(hold.hisHoldId).catch(ifConflict);
    if (!appointment) {
      await this.markReleased(id);
      return null;
    }
    const { appointmentId } = appointment;
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.appointmentHold.updateMany({
        where: { id, status: { not: 'BOOKED' } },
        data: { status: 'BOOKED', appointmentId },
      });
      // A cancellation finds the payment to refund by this.
      await tx.paymentAttempt.updateMany({
        where: { purpose: 'APPOINTMENT', targetId: id, status: 'PAID' },
        data: { appointmentId },
      });
      if (count === 0) return;
      await this.reminders.plan(profileId, appointment, tx);
      await this.noShows.plan(profileId, appointment, tx);
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'appointment.booked',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
    });
    return appointment;
  }

  /**
   * Books the slot that this payment was for. If the slot has been released, or the account was
   * deleted meanwhile, the payment is refunded in full. Safe to repeat.
   */
  async confirmPaid(paymentId: string): Promise<'booked' | 'refunded'> {
    const payment = await this.prisma.paymentAttempt.findUniqueOrThrow({
      where: { id: paymentId },
      include: { account: true },
    });
    const { purpose, status, targetId: holdId, account } = payment;
    if (purpose !== 'APPOINTMENT' || status !== 'PAID') {
      throw new Error(`Payment ${paymentId} has not paid for an appointment`);
    }
    const hold = await this.prisma.appointmentHold.findUnique({ where: { id: holdId } });
    if (hold && (hold.status === 'BOOKED' || account.status === 'ACTIVE')) {
      if (await this.confirm(hold)) return 'booked';
    } else if (hold) {
      await this.free(hold);
    }
    const batch = `hold:${holdId}`;
    const reason = 'The slot was no longer held when the payment arrived';
    await this.refunds.prepare(batch, { type: 'appointment_hold', id: holdId }, reason);
    await this.refunds.send(batch);
    return 'refunded';
  }

  /**
   * Lets the patient pay at the branch after all. A payment that arrives later all the same is
   * saved on the appointment, like any other. Returns null if the slot is no longer held.
   */
  async payAtBranch({ id }: AppointmentHold): Promise<AppointmentHold | null> {
    const { count } = await this.prisma.appointmentHold.updateMany({
      where: { id, status: 'HELD', isVideo: false },
      data: { prepayPaise: null },
    });
    return count === 0 ? null : this.prisma.appointmentHold.findUnique({ where: { id } });
  }

  /**
   * Frees what this account holds with a doctor on a day, because the patient now wants another
   * time. A slot whose payment has begun stays held.
   */
  async giveUpUnpaid(
    { accountId, profileId, doctorId }: Pick<NewHold, 'accountId' | 'profileId' | 'doctorId'>,
    startsAt: Date,
  ): Promise<void> {
    const day = startOfIndianDay(startsAt.getTime());
    const holds = await this.prisma.appointmentHold.findMany({
      where: {
        accountId,
        profileId,
        doctorId,
        status: 'HELD',
        prepayPaise: { not: null },
        startsAt: { gte: new Date(day), lt: new Date(day + DAY_MS) },
      },
    });
    for (const hold of holds) {
      const payments = await this.prisma.paymentAttempt.count({
        where: { purpose: 'APPOINTMENT', targetId: hold.id, status: { in: ['PENDING', 'PAID'] } },
      });
      if (payments === 0) await this.free(hold);
    }
  }

  /** Frees the slot of a hold whose time is up. */
  async release(holdId: string): Promise<void> {
    const hold = await this.prisma.appointmentHold.findUnique({
      where: { id: holdId, status: 'HELD', expiresAt: { lte: new Date() } },
    });
    if (hold) await this.free(hold);
  }

  /** Starts a release for every hold whose own job was lost or kept failing. */
  async sweep(): Promise<void> {
    const overdue = await this.prisma.appointmentHold.findMany({
      where: { status: 'HELD', expiresAt: { lte: new Date() } },
    });
    for (const hold of overdue) await this.addReleaseJob(hold);
  }

  /** The hospital system first: if that fails, the row still says that there is a slot to free. */
  private async free({ id, hisHoldId }: AppointmentHold): Promise<void> {
    await this.scheduling.releaseHold(hisHoldId);
    await this.markReleased(id);
  }

  private async markReleased(id: string): Promise<void> {
    await this.prisma.appointmentHold.updateMany({
      where: { id, status: 'HELD' },
      data: { status: 'RELEASED' },
    });
  }

  private async addReleaseJob({ id, expiresAt }: AppointmentHold): Promise<void> {
    const delay = Math.max(0, expiresAt.getTime() - Date.now());
    const deduplication = { id: `release-${id}` };
    await this.queue.add('release', { holdId: id }, { delay, deduplication });
  }
}

/** A slot that is taken, or that the hospital has withdrawn, is equally lost to the patient. */
function ifTaken(error: unknown): null {
  if (error instanceof PortError && error.code === 'NOT_FOUND') return null;
  return ifConflict(error);
}

function ifConflict(error: unknown): null {
  if (error instanceof PortError && error.code === 'CONFLICT') return null;
  throw error;
}
