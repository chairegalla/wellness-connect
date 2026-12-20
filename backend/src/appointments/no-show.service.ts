import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../app-config/app-config.service.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { NoticeService } from './notice.service.js';
import { VideoAttendanceService } from './video-attendance.service.js';
import { videoTimes } from './video-window.js';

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
    private readonly attendance: VideoAttendanceService,
    private readonly config: AppConfigService,
  ) {}

  /**
   * Plans the check of a video consultation, in place of one planned for another time, and adds the
   * row that the consultation itself needs.
   */
  async plan(
    profileId: string,
    { appointmentId, mode, startsAt }: HisAppointment,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    if (mode !== 'video') return;
    const dueAt = videoTimes(startsAt).closesAt;
    await client.videoVisit.createMany({
      data: [{ appointmentId, profileId, startsAt: new Date(startsAt) }],
      skipDuplicates: true,
    });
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

  /**
   * Marks the patient as not attended and tells them. The fee is kept, so this is only for a doctor
   * who waited in vain. Safe to repeat.
   */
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
    if (videoTimes(appointment.startsAt).closesAt > new Date()) {
      return this.plan(profileId, appointment);
    }
    if (!isMarked) {
      // The app does not let anybody join while video consultations are turned off.
      if (!this.config.isOn('telehealth')) return this.drop(appointmentId);
      const planned = await this.attendance.find(appointment);
      const visit = planned && (await this.attendance.refresh(planned));
      if (!visit?.doctorJoinedAt || visit.patientJoinedAt) return this.drop(appointmentId);
      await this.scheduling.markNoShow(appointmentId);
    }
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
