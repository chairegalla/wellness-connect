import { HttpStatus, Injectable } from '@nestjs/common';
import { OpenScheduleService } from '../app-config/open-schedule.service.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { AppointmentHold } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { AppointmentListService, type AppointmentDetails } from './appointment-list.service.js';
import { HoldService } from './hold.service.js';
import { LimitReachedError, LimitService } from './limit.service.js';
import { SlotService, type Place } from './slot.service.js';

export type BookingRequest = Place & {
  slotId: string;
  /** When to pay for a visit in person. A video consultation is always paid for first. */
  payment: 'now' | 'at-branch';
};

export type BookingResult =
  | { status: 'booked'; appointment: AppointmentDetails; feeDuePaise: number | null }
  | { status: 'awaiting-payment'; holdId: string; amountPaise: number; expiresAt: string };

@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
    private readonly schedule: OpenScheduleService,
    private readonly slots: SlotService,
    private readonly holds: HoldService,
    private readonly limits: LimitService,
    private readonly appointments: AppointmentListService,
  ) {}

  /**
   * Books an in-person slot at once, unless the patient wants to pay now. That slot, like every
   * video slot, is held until it is paid for. The same request sent again, for example after a
   * lost connection, gets the same answer.
   */
  async book(
    accountId: string,
    profileId: string,
    request: BookingRequest,
  ): Promise<BookingResult> {
    const { doctorId, branchId, mode, slotId } = request;
    const isPaidNow = request.payment === 'now';
    const doctor = await this.schedule.getDoctor(doctorId);
    if (!doctor) {
      throw apiError(HttpStatus.NOT_FOUND, 'DOCTOR_NOT_FOUND', 'This doctor was not found.');
    }
    const fee =
      doctor.fees.find((item) => item.branchId === branchId && item.mode === mode)?.amountPaise ??
      null;

    const earlier = await this.earlierResult(accountId, profileId, slotId, fee, isPaidNow);
    if (earlier) return earlier;

    const slot = await this.slots.findFree(request, slotId);
    if (slot) {
      // Without a fee nobody could pay for the video consultation, or it would be free by mistake.
      if (mode === 'video' && fee === null) {
        throw new PortError('UNAVAILABLE', `No video fee for ${doctorId} at ${branchId}`);
      }
      const { hisPatientId } = await this.prisma.profile.findUniqueOrThrow({
        where: { id: profileId },
      });
      const isVideo = slot.mode === 'video';
      const startsAt = new Date(slot.startsAt);
      await this.holds.giveUpUnpaid({ accountId, profileId, doctorId }, startsAt);
      const known = await this.limits.read(hisPatientId);
      const hold = await this.withinLimits(async () => {
        // First without reserving the slot, which would keep it from others for a moment.
        await this.limits.requireRoom(profileId, known, slot);
        return this.holds.hold(
          {
            accountId,
            profileId,
            hisPatientId,
            slotId,
            doctorId,
            isVideo,
            startsAt,
            branchId,
            prepayPaise: (isVideo || isPaidNow) && fee ? fee : null,
          },
          (tx) => this.limits.requireRoom(profileId, known, slot, tx),
        );
      });
      const result = hold && (await this.finish(hold, fee));
      if (result) return result;
    }
    throw await this.slots.takenError(request, slotId);
  }

  private async withinLimits<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      throw error instanceof LimitReachedError ? await this.limits.describe(error) : error;
    }
  }

  /** What this account already has for the slot, if it is still worth anything. */
  private async earlierResult(
    accountId: string,
    profileId: string,
    slotId: string,
    fee: number | null,
    isPaidNow: boolean,
  ): Promise<BookingResult | null> {
    const hold = await this.prisma.appointmentHold.findFirst({
      where: { accountId, profileId, slotId, status: { not: 'RELEASED' } },
      orderBy: { createdAt: 'desc' },
    });
    if (!hold) return null;
    if (hold.status === 'HELD') {
      if (hold.prepayPaise !== null && hold.expiresAt <= new Date()) {
        await this.holds.release(hold.id);
        return null;
      }
      const changed = hold.isVideo || isPaidNow ? hold : await this.holds.payAtBranch(hold);
      return changed && this.finish(changed, fee);
    }
    const appointment = await this.scheduling.getAppointment(hold.appointmentId!);
    // If it was cancelled or moved since then, this is a new booking.
    return appointment?.status === 'booked' &&
      Date.parse(appointment.startsAt) === hold.startsAt.getTime()
      ? this.booked(appointment, hold, fee)
      : null;
  }

  private async finish(hold: AppointmentHold, fee: number | null): Promise<BookingResult | null> {
    if (hold.prepayPaise !== null) {
      return {
        status: 'awaiting-payment',
        holdId: hold.id,
        amountPaise: hold.prepayPaise,
        expiresAt: hold.expiresAt.toISOString(),
      };
    }
    const appointment = await this.holds.confirm(hold);
    return appointment && this.booked(appointment, hold, fee);
  }

  private async booked(
    appointment: HisAppointment,
    { prepayPaise }: AppointmentHold,
    fee: number | null,
  ): Promise<BookingResult> {
    const [details] = await this.appointments.describe([appointment]);
    return {
      status: 'booked',
      appointment: details!,
      feeDuePaise: prepayPaise === null ? fee : null,
    };
  }
}
