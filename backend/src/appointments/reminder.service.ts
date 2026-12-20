import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, ReminderKind } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { NotificationService } from '../notifications/notification.service.js';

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
    private readonly notifications: NotificationService,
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

    const body = await this.describe(appointment);
    const sent = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs finds the row.
      const { count } = await tx.appointmentReminder.deleteMany({ where: { id: reminderId } });
      if (count === 0 || isTooLate) return [];
      const links = await tx.profileLink.findMany({ where: { profileId, endedAt: null } });
      const messages = links.map(({ accountId, relationship }) => ({
        accountId,
        profileId,
        category: 'APPOINTMENTS' as const,
        title:
          relationship === 'SELF'
            ? 'Appointment reminder'
            : 'Appointment reminder for a family member',
        body,
        deepLink: `/appointment?id=${encodeURIComponent(appointmentId)}`,
      }));
      for (const message of messages) await this.notifications.addToInbox(message, tx);
      return messages;
    });
    for (const message of sent) await this.notifications.sendPush(message);
  }

  /** Without the specialty, which could tell others who see the phone about a health problem. */
  private async describe({ doctorId, branchId, mode, startsAt }: HisAppointment): Promise<string> {
    const [doctor, branches] = await Promise.all([
      this.scheduling.getDoctor(doctorId),
      this.scheduling.listBranches(),
    ]);
    const parts = [
      doctor?.name,
      mode === 'video' ? 'Video consultation' : undefined,
      branches.find((branch) => branch.branchId === branchId)?.name,
      formatTime(startsAt),
    ];
    return parts.filter(Boolean).join(' · ');
  }
}

function dueTime(startsAt: string, kind: ReminderKind): Date {
  return new Date(Date.parse(startsAt) - NOTICE_MS[kind]);
}

/** In India, for example "Mon, 21 Dec, 9:30 am". */
function formatTime(startsAt: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(startsAt));
}
