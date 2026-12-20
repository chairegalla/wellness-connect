import { HttpStatus, Injectable, type HttpException } from '@nestjs/common';
import { apiError } from '../config/api-error.js';
import { countFromEnv } from '../config/env.js';
import { startOfIndianDay } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { AppointmentListService, isUpcoming } from './appointment-list.service.js';

/** More than the time between an answer from the hospital system and saving it here. */
const JUST_BOOKED_MS = 60_000;

/** What the hospital system knew about a patient's appointments at one moment. */
export interface KnownAppointments {
  readAt: number;
  appointments: HisAppointment[];
}

/** A time with a doctor that the patient wants. */
export interface WantedTime {
  doctorId: string;
  startsAt: string;
}

/** The appointments that stand in the way. `heldSlots` counts slots waiting for their payment. */
interface InTheWay {
  code: 'BOOKING_LIMIT_REACHED' | 'DOCTOR_DAY_LIMIT_REACHED';
  appointments: HisAppointment[];
  heldSlots: number;
}

export class LimitReachedError extends Error {
  constructor(readonly inTheWay: InTheWay) {
    super(inTheWay.code);
  }
}

/** How many appointments one person can have at a time. Slots held for a payment count too. */
@Injectable()
export class LimitService {
  private readonly maxUpcoming = countFromEnv('MAX_UPCOMING_APPOINTMENTS', 5);
  private readonly maxPerDoctorAndDay = countFromEnv('MAX_APPOINTMENTS_PER_DOCTOR_AND_DAY', 1);

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
    private readonly list: AppointmentListService,
  ) {}

  async read(hisPatientId: string): Promise<KnownAppointments> {
    const readAt = Date.now();
    return { readAt, appointments: await this.scheduling.listAppointments(hisPatientId) };
  }

  /** Throws a `LimitReachedError` if the person cannot have one more appointment at this time. */
  async requireRoom(
    profileId: string,
    known: KnownAppointments,
    wanted: WantedTime,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const upcoming = known.appointments.filter((item) => isUpcoming(item, Date.now()));
    const held = await this.heldSince(profileId, known, upcoming, client);
    if (upcoming.length + held.length >= this.maxUpcoming) {
      throw new LimitReachedError({
        code: 'BOOKING_LIMIT_REACHED',
        appointments: upcoming,
        heldSlots: held.length,
      });
    }
    this.requireRoomOnDay(upcoming, held, wanted);
  }

  /** The same for an appointment that moves: the total stays as it is, but the day can change. */
  async requireRoomToMove(
    profileId: string,
    known: KnownAppointments,
    { appointmentId, doctorId }: HisAppointment,
    startsAt: string,
  ): Promise<void> {
    const others = known.appointments.filter(
      (item) => item.appointmentId !== appointmentId && isUpcoming(item, Date.now()),
    );
    const held = await this.heldSince(profileId, known, others, this.prisma);
    this.requireRoomOnDay(others, held, { doctorId, startsAt });
  }

  /** The error for the app, with the appointments that the patient could move or cancel. */
  async describe({ inTheWay }: LimitReachedError): Promise<HttpException> {
    const { code, heldSlots } = inTheWay;
    const appointments = (await this.list.describe(inTheWay.appointments)).sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    );
    const isTotal = code === 'BOOKING_LIMIT_REACHED';
    return apiError(
      HttpStatus.CONFLICT,
      code,
      isTotal
        ? 'This person already has as many upcoming appointments as allowed.'
        : 'This person already has an appointment with this doctor on that day.',
      { limit: isTotal ? this.maxUpcoming : this.maxPerDoctorAndDay, appointments, heldSlots },
    );
  }

  private requireRoomOnDay(
    upcoming: HisAppointment[],
    held: WantedTime[],
    wanted: WantedTime,
  ): void {
    const isSame = (item: WantedTime) =>
      item.doctorId === wanted.doctorId && dayOf(item) === dayOf(wanted);
    const appointments = upcoming.filter(isSame);
    const heldSlots = held.filter(isSame).length;
    if (appointments.length + heldSlots < this.maxPerDoctorAndDay) return;
    throw new LimitReachedError({ code: 'DOCTOR_DAY_LIMIT_REACHED', appointments, heldSlots });
  }

  /** Slots being held, and bookings made after the hospital system was asked. */
  private async heldSince(
    profileId: string,
    { readAt, appointments }: KnownAppointments,
    upcoming: HisAppointment[],
    client: Prisma.TransactionClient,
  ): Promise<WantedTime[]> {
    const holds = await client.appointmentHold.findMany({
      where: {
        profileId,
        OR: [
          { status: 'HELD', expiresAt: { gt: new Date() } },
          { status: 'BOOKED', updatedAt: { gte: new Date(readAt - JUST_BOOKED_MS) } },
        ],
      },
    });
    const ids = new Set(appointments.map(({ appointmentId }) => appointmentId));
    return holds
      .filter(({ appointmentId }) => !appointmentId || !ids.has(appointmentId))
      .map(({ doctorId, startsAt }) => ({ doctorId, startsAt: startsAt.toISOString() }))
      .filter((slot) => !upcoming.some((item) => isSameTime(item, slot)));
  }
}

const dayOf = ({ startsAt }: WantedTime) => startOfIndianDay(Date.parse(startsAt));

/** The booking that a hold is just becoming, or has become without our knowing. */
function isSameTime(a: WantedTime, b: WantedTime): boolean {
  return a.doctorId === b.doctorId && Date.parse(a.startsAt) === Date.parse(b.startsAt);
}
