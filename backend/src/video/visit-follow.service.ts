import { randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { NoShowService } from '../appointments/no-show.service.js';
import { NoticeService } from '../appointments/notice.service.js';
import { VideoAttendanceService } from '../appointments/video-attendance.service.js';
import { isLive, videoTimes } from '../appointments/video-window.js';
import { AuditService } from '../audit/audit.service.js';
import { requireEnv } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import type { VideoVisit } from '../generated/prisma/client.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { VideoProvider } from '../integrations/ports/video.port.js';
import { hashKey } from './doctor-visits.service.js';

/** More than the 10 minutes before the start from which people can join. */
const SOON_MS = 15 * 60_000;

/**
 * Follows every video consultation from its booking to its end: sends the doctor the link, sees who
 * joined, and tells the patient when the doctor did not. What is done is in the database, so each
 * step can be repeated.
 */
@Injectable()
export class VisitFollowService {
  private readonly logger = new Logger(VisitFollowService.name);
  private readonly doctorUrl = readDoctorUrl();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly video: VideoProvider,
    private readonly attendance: VideoAttendanceService,
    private readonly noShows: NoShowService,
    private readonly notices: NoticeService,
  ) {}

  /** Runs every minute. One that fails holds up none of the others. */
  async followAll(): Promise<void> {
    const soon = new Date(Date.now() + SOON_MS);
    const visits = await this.prisma.videoVisit.findMany({
      where: { closedAt: null, OR: [{ doctorLinkSentAt: null }, { startsAt: { lte: soon } }] },
      orderBy: { startsAt: 'asc' },
    });
    let failed = 0;
    for (const visit of visits) {
      try {
        await this.follow(visit);
      } catch (error) {
        failed += 1;
        this.logger.error({ err: error, visitId: visit.id }, 'Could not follow a video visit');
      }
    }
    if (failed > 0) throw new Error(`${failed} video visits could not be followed`);
  }

  async follow(planned: VideoVisit): Promise<void> {
    const { appointmentId, profileId, startsAt } = planned;
    const appointment = await this.scheduling.getAppointment(appointmentId);
    const isSame =
      appointment?.mode === 'video' && Date.parse(appointment.startsAt) === startsAt.getTime();
    if (!isSame || !isLive(appointment.status)) {
      // The hospital has moved it: the new time gets a row of its own.
      if (appointment && !isSame && appointment.status === 'booked') {
        await this.noShows.plan(profileId, appointment);
      }
      return this.close(planned);
    }
    const now = new Date();
    const { doctorDueAt, closesAt, roomExpiresAt } = videoTimes(startsAt);
    if (!planned.doctorLinkSentAt && now < closesAt) await this.sendLink(planned);

    const visit = await this.attendance.refresh(planned);
    if (visit.patientJoinedAt) await this.noShows.drop(appointmentId);
    if (!visit.doctorJoinedAt && now >= doctorDueAt) return this.miss(visit, appointment);
    if (now < roomExpiresAt) return;
    // The doctor can still add the notes.
    if (visit.patientJoinedAt) await this.scheduling.completeAppointment(appointmentId);
    await this.close(visit);
  }

  /** Each link has a new key, so an earlier one no longer works. */
  private async sendLink({ id, appointmentId }: VideoVisit): Promise<void> {
    const key = randomBytes(32).toString('base64url');
    const doctorKeyHash = hashKey(key);
    await this.prisma.videoVisit.update({ where: { id }, data: { doctorKeyHash } });
    // Behind the "#", which browsers do not send to the server, so that no log has the key.
    await this.scheduling.saveDoctorLink(appointmentId, `${this.doctorUrl}#${id}.${key}`);
    const { count } = await this.prisma.videoVisit.updateMany({
      where: { id, doctorKeyHash },
      data: { doctorLinkSentAt: new Date() },
    });
    // Another run has made a newer key meanwhile, and nobody knows whose link came last.
    if (count === 0) {
      await this.prisma.videoVisit.updateMany({ where: { id }, data: { doctorLinkSentAt: null } });
    }
  }

  /** Offers the patient another time or a refund. Nobody can join any more. */
  private async miss(visit: VideoVisit, appointment: HisAppointment): Promise<void> {
    const { id, appointmentId, profileId, roomId } = visit;
    // First, because nobody would end it later. Who was in it is still known afterwards.
    if (roomId) await this.video.endRoom(roomId);
    const about = await this.notices.describe(appointment);
    const message = {
      title: 'The doctor did not join',
      body: `${about} · Choose another time at no extra cost, or get a full refund.`,
    };
    const now = new Date();
    const messages = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs finds it open.
      const { count } = await tx.videoVisit.updateMany({
        where: { id, doctorMissedAt: null, closedAt: null },
        data: { doctorMissedAt: now, closedAt: now },
      });
      if (count === 0) return [];
      await this.noShows.drop(appointmentId, tx);
      await this.audit.record(
        {
          actor: { type: 'SYSTEM', id: 'video-visits' },
          action: 'appointment.missed_by_doctor',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
      return this.notices.addToInboxes(profileId, appointmentId, message, tx);
    });
    await this.notices.push(messages);
  }

  private async close({ id, roomId }: VideoVisit): Promise<void> {
    if (roomId) await this.video.endRoom(roomId);
    await this.prisma.videoVisit.updateMany({
      where: { id, closedAt: null },
      data: { closedAt: new Date() },
    });
  }
}

/** Stops the backend at startup when doctors could not open the links, or not safely. */
function readDoctorUrl(): string {
  const url = requireEnv('DOCTOR_VISIT_URL');
  if (!/^(https:\/\/|http:\/\/localhost[:/])[^#]+$/.test(url)) {
    throw new Error('DOCTOR_VISIT_URL must be an https address without a "#".');
  }
  return url;
}
