import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { NoticeService } from './notice.service.js';

/** Patients can join a video consultation until this long after its start. */
const JOIN_WINDOW_MS = 30 * 60_000;

/**
 * Video consultations that the patient has not joined yet, each with a check for when the join
 * window closes. Branches record missed visits in the hospital system themselves.
 */
@Injectable()
export class NoShowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly notices: NoticeService,
  ) {}

  /** Plans the check of a video consultation, in place of one planned for another time. */
  async plan(
    profileId: string,
    { appointmentId, mode, startsAt }: HisAppointment,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    if (mode !== 'video') return;
    const dueAt = closingTime(startsAt);
    await client.videoNoShowCheck.upsert({
      where: { appointmentId },
      create: { appointmentId, profileId, dueAt },
      update: { dueAt },
    });
  }

  /** No check is needed: the patient has joined, or the consultation will not take place. */
  async drop(appointmentId: string, client: Prisma.TransactionClient = this.prisma): Promise<void> {
    await client.videoNoShowCheck.deleteMany({ where: { appointmentId } });
  }

  /** The appointments to check now. */
  async due(): Promise<string[]> {
    const checks = await this.prisma.videoNoShowCheck.findMany({
      where: { dueAt: { lte: new Date() } },
      orderBy: { dueAt: 'asc' },
    });
    return checks.map(({ appointmentId }) => appointmentId);
  }

  /** Marks the patient as not attended and tells them. The fee is kept. Safe to repeat. */
  async check(appointmentId: string): Promise<void> {
    const check = await this.prisma.videoNoShowCheck.findUnique({
      where: { appointmentId, dueAt: { lte: new Date() } },
    });
    if (!check) return;
    const { profileId } = check;
    const appointment = await this.scheduling.getAppointment(appointmentId);
    const isMarked = appointment?.status === 'no-show';
    if (!appointment || (appointment.status !== 'booked' && !isMarked)) {
      return this.drop(appointmentId);
    }
    // The hospital has moved it.
    if (closingTime(appointment.startsAt) > new Date()) return this.plan(profileId, appointment);

    if (!isMarked) await this.scheduling.markNoShow(appointmentId);
    const body = `${await this.notices.describe(appointment)} · The fee is not refunded.`;
    const messages = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs finds the row.
      const { count } = await tx.videoNoShowCheck.deleteMany({ where: { appointmentId } });
      if (count === 0) return [];
      await this.audit.record(
        {
          actor: { type: 'SYSTEM', id: 'no-show' },
          action: 'appointment.no_show',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
      const message = { title: 'Missed video consultation', body };
      return this.notices.addToInboxes(profileId, appointmentId, message, tx);
    });
    await this.notices.push(messages);
  }
}

function closingTime(startsAt: string): Date {
  return new Date(Date.parse(startsAt) + JOIN_WINDOW_MS);
}
