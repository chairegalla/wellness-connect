import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, ReminderKind } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { NoticeService } from './notice.service.js';

const HOUR_MS = 60 * 60_000;
const NOTICE_MS: Record<ReminderKind, number> = {
  DAY_BEFORE: 24 * HOUR_MS,
  TWO_HOURS_BEFORE: 2 * HOUR_MS,
};
const KINDS = Object.keys(NOTICE_MS) as ReminderKind[];

/** Reminders before an appointment. What is still to be sent is in the database, not in Redis. */
@Injectable()
export class ReminderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingPort,
    private readonly notices: NoticeService,
  ) {}

  /** Plans the reminders that are not due yet, in place of any planned for another time. */
  async plan(
    profileId: string,
    { appointmentId, startsAt }: Pick<HisAppointment, 'appointmentId' | 'startsAt'>,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await this.drop(appointmentId, client);
    const data = KINDS.map((kind) => ({
      appointmentId,
      profileId,
      kind,
      dueAt: dueTime(startsAt, kind),
    })).filter(({ dueAt }) => dueAt.getTime() > Date.now());
    await client.appointmentReminder.createMany({ data, skipDuplicates: true });
  }

  /**
   * Plans them for an appointment that may have been booked outside the app, or been moved. Those
   * that are right already stay, as one of them may be just about to be sent.
   */
  async follow(profileId: string, appointment: HisAppointment): Promise<void> {
    const { appointmentId, startsAt } = appointment;
    const planned = await this.prisma.appointmentReminder.findMany({ where: { appointmentId } });
    const isRight = ({ kind, dueAt }: (typeof planned)[number]) =>
      dueAt.getTime() === dueTime(startsAt, kind).getTime();
    if (planned.length > 0 && planned.every(isRight)) return;
    await this.prisma.$transaction((tx) => this.plan(profileId, appointment, tx));
  }

  async drop(appointmentId: string, client: Prisma.TransactionClient = this.prisma): Promise<void> {
    await client.appointmentReminder.deleteMany({ where: { appointmentId } });
  }

  /** The IDs of the reminders to send now. */
  async due(): Promise<string[]> {
    const reminders = await this.prisma.appointmentReminder.findMany({
      where: { dueAt: { lte: new Date() } },
      orderBy: { dueAt: 'asc' },
    });
    return reminders.map(({ id }) => id);
  }

  /** Reminds every account linked to the person. Safe to repeat: the row goes with the message. */
  async send(reminderId: string): Promise<void> {
    const reminder = await this.prisma.appointmentReminder.findUnique({
      where: { id: reminderId, dueAt: { lte: new Date() } },
    });
    if (!reminder) return;
    const { appointmentId, profileId, kind } = reminder;
    const appointment = await this.scheduling.getAppointment(appointmentId);
    if (appointment?.status !== 'booked') return this.drop(appointmentId);
    const { startsAt } = appointment;
    // The hospital has moved it, so the time of both reminders is wrong.
    if (dueTime(startsAt, kind).getTime() !== reminder.dueAt.getTime()) {
      return this.plan(profileId, appointment);
    }
    // After a long outage, one reminder is enough, and none once the appointment has started.
    const left = Date.parse(startsAt) - Date.now();
    const isTooLate = left <= (kind === 'DAY_BEFORE' ? NOTICE_MS.TWO_HOURS_BEFORE : 0);

    const body = await this.notices.describe(appointment);
    const sent = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs finds the row.
      const { count } = await tx.appointmentReminder.deleteMany({ where: { id: reminderId } });
      if (count === 0 || isTooLate) return [];
      const message = { title: 'Appointment reminder', body };
      return this.notices.addToInboxes(profileId, appointmentId, message, tx);
    });
    await this.notices.push(sent);
  }
}

function dueTime(startsAt: string, kind: ReminderKind): Date {
  return new Date(Date.parse(startsAt) - NOTICE_MS[kind]);
}
