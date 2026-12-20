import { HttpStatus, Injectable } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { slotWindow } from '../doctors/slot-window.js';
import type { AppointmentHold } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import {
  SchedulingPort,
  type ConsultationMode,
  type HisAppointment,
} from '../integrations/ports/scheduling.port.js';
import { AppointmentListService, type AppointmentDetails } from './appointment-list.service.js';
import { HoldService } from './hold.service.js';

const MAX_NEXT_SLOTS = 5;

export interface BookingRequest {
  doctorId: string;
  branchId: string;
  mode: ConsultationMode;
  slotId: string;
}

export type BookingResult =
  | { status: 'booked'; appointment: AppointmentDetails; feeDuePaise: number | null }
  | { status: 'awaiting-payment'; holdId: string; amountPaise: number; expiresAt: string };

@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
    private readonly holds: HoldService,
    private readonly appointments: AppointmentListService,
  ) {}

  /**
   * Books an in-person slot at once. A video slot is held until it is paid for. The same request
   * sent again, for example after a lost connection, gets the same answer.
   */
  async book(
    accountId: string,
    profileId: string,
    request: BookingRequest,
  ): Promise<BookingResult> {
    const { doctorId, branchId, mode, slotId } = request;
    const doctor = await this.scheduling.getDoctor(doctorId);
    if (!doctor) {
      throw apiError(HttpStatus.NOT_FOUND, 'DOCTOR_NOT_FOUND', 'This doctor was not found.');
    }
    const fee =
      doctor.fees.find((item) => item.branchId === branchId && item.mode === mode)?.amountPaise ??
      null;

    const earlier = await this.earlierResult(accountId, profileId, slotId, fee);
    if (earlier) return earlier;

    const slots = await this.scheduling.listSlots({ doctorId, branchId, mode, ...slotWindow() });
    const slot = slots.find((item) => item.slotId === slotId);
    if (slot) {
      // Without a fee nobody could pay for the video consultation, or it would be free by mistake.
      if (mode === 'video' && fee === null) {
        throw new PortError('UNAVAILABLE', `No video fee for ${doctorId} at ${branchId}`);
      }
      const { hisPatientId } = await this.prisma.profile.findUniqueOrThrow({
        where: { id: profileId },
      });
      const hold = await this.holds.hold({
        accountId,
        profileId,
        hisPatientId,
        slotId,
        startsAt: new Date(slot.startsAt),
        branchId,
        prepayPaise: mode === 'video' && fee ? fee : null,
      });
      const result = hold && (await this.finish(hold, fee));
      if (result) return result;
    }
    const free = await this.scheduling.listSlots({ doctorId, branchId, mode, ...slotWindow() });
    throw apiError(HttpStatus.CONFLICT, 'SLOT_TAKEN', 'This time is no longer available.', {
      nextSlots: free.filter((item) => item.slotId !== slotId).slice(0, MAX_NEXT_SLOTS),
    });
  }

  /** What this account already has for the slot, if it is still worth anything. */
  private async earlierResult(
    accountId: string,
    profileId: string,
    slotId: string,
    fee: number | null,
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
      return this.finish(hold, fee);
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
