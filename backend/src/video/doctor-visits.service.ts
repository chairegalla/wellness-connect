import { createHash } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { NoShowService } from '../appointments/no-show.service.js';
import { VideoAttendanceService } from '../appointments/video-attendance.service.js';
import { isLive, videoTimes } from '../appointments/video-window.js';
import { AuditService } from '../audit/audit.service.js';
import { ageInYears } from '../config/age.js';
import { apiError } from '../config/api-error.js';
import { DAY_MS } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma, Profile, VideoVisit } from '../generated/prisma/client.js';
import { RecordsPort, type NewConsultation } from '../integrations/ports/records.port.js';
import { SchedulingPort, type HisAppointment } from '../integrations/ports/scheduling.port.js';
import { VideoProvider } from '../integrations/ports/video.port.js';
import { ProfileNotificationService } from '../notifications/profile-notification.service.js';
import { visitNotFound, visitOver, VisitRoomService } from './visit-room.service.js';

/** The notes can be written down until this long after the start. */
const LINK_LIFE_MS = DAY_MS;

/** What the doctor's link holds: the ID of our row, and the key that proves who it was sent to. */
export interface DoctorLink {
  visitId: string;
  key: string;
}

export interface DoctorVisit {
  startsAt: string;
  opensAt: string;
  closesAt: string;
  state: 'early' | 'open' | 'missed' | 'cancelled' | 'over';
  patient: { name: string; age: number; gender: 'female' | 'male' | 'other'; hospitalId: string };
  /** Who is present for a family member. Null when it is the patient, or nobody has joined yet. */
  accountHolder: { name: string; relationship: string } | null;
  isIdentityConfirmed: boolean;
  isOutcomeSaved: boolean;
}

export type Outcome = Pick<NewConsultation, 'summary' | 'medicines'>;

interface Found {
  visit: VideoVisit & { profile: Profile };
  appointment: HisAppointment;
}

/**
 * The doctor's side of a video consultation. Doctors have no account here: the hospital system
 * shows the assigned doctor a link with a secret key, and whoever has that key is the doctor.
 */
@Injectable()
export class DoctorVisitsService {
  private readonly logger = new Logger(DoctorVisitsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly records: RecordsPort,
    private readonly video: VideoProvider,
    private readonly noShows: NoShowService,
    private readonly attendance: VideoAttendanceService,
    private readonly rooms: VisitRoomService,
    private readonly notifications: ProfileNotificationService,
  ) {}

  async get(link: DoctorLink): Promise<DoctorVisit> {
    const found = await this.find(link);
    await this.log(found, 'video_visit.viewed');
    return this.describe(found);
  }

  async join(link: DoctorLink): Promise<{ url: string; expiresAt: string }> {
    const found = await this.find(link);
    const { visit, appointment } = found;
    this.rooms.requireOpen(visit, appointment);
    const doctor = await this.scheduling.getDoctor(appointment.doctorId);
    const token = await this.rooms.createToken(visit, 'doctor', doctor?.name ?? 'Doctor');
    await this.log(found, 'video_visit.token_issued');
    return { url: token.browserUrl, expiresAt: token.expiresAt };
  }

  /** The doctor has checked that the person in the call is the patient. */
  async confirmIdentity(link: DoctorLink): Promise<DoctorVisit> {
    const found = await this.find(link);
    const { visit } = found;
    if (!visit.identityConfirmedAt) {
      if (visit.outcomeSavedAt) throw visitOver();
      await this.requireCall(found);
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.videoVisit.updateMany({
          where: { id: visit.id, identityConfirmedAt: null },
          data: { identityConfirmedAt: new Date() },
        });
        if (count > 0) await this.log(found, 'video_visit.identity_confirmed', tx);
      });
    }
    return this.describe(await this.find(link));
  }

  /**
   * Adds the notes and the e-prescription to the patient's records, which ends the consultation.
   * Can be sent again after a lost answer.
   */
  async saveOutcome(link: DoctorLink, outcome: Outcome): Promise<DoctorVisit> {
    const found = await this.find(link);
    const { appointment } = found;
    if (found.visit.outcomeSavedAt) {
      throw apiError(HttpStatus.CONFLICT, 'OUTCOME_SAVED', 'The notes were saved before.');
    }
    const visit = await this.requireCall(found);
    if (outcome.medicines.length > 0 && !visit.identityConfirmedAt) {
      throw apiError(
        HttpStatus.CONFLICT,
        'IDENTITY_NOT_CONFIRMED',
        'Confirm the identity of the patient before you prescribe medicines.',
      );
    }
    const { appointmentId, patientId, doctorId, branchId } = appointment;
    const started = Math.max(visit.patientJoinedAt!.getTime(), visit.doctorJoinedAt!.getTime());
    const latestEnd = videoTimes(visit.startsAt).roomExpiresAt.getTime();
    const saved = await this.records.saveConsultation({
      ...outcome,
      reference: visit.id,
      appointmentId,
      patientId,
      doctorId,
      branchId,
      startedAt: new Date(started).toISOString(),
      endedAt: new Date(Math.min(Date.now(), latestEnd)).toISOString(),
    });
    await this.scheduling.completeAppointment(appointmentId);
    await this.finish(found, saved);
    return this.describe(await this.find(link));
  }

  private async finish(
    found: Found,
    { visitId, prescriptionId }: { visitId: string; prescriptionId: string | null },
  ): Promise<void> {
    const { id, profileId, profile, appointmentId, roomId } = found.visit;
    const now = new Date();
    const messages = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs finds it open.
      const { count } = await tx.videoVisit.updateMany({
        where: { id, outcomeSavedAt: null },
        data: { outcomeSavedAt: now, hisVisitId: visitId, prescriptionId, closedAt: now },
      });
      if (count === 0) return [];
      await this.noShows.drop(appointmentId, tx);
      await this.log(found, 'video_visit.outcome_saved', tx);
      const accountIds = await this.notifications.recipients(profileId, now, tx);
      // Shown on locked phones, so without what was prescribed.
      const notification = {
        profileId,
        category: 'REPORTS' as const,
        title: prescriptionId ? 'New prescription' : 'Notes from your doctor',
        body: `${profile.fullName} · Video consultation`,
        deepLink: prescriptionId
          ? `/prescription?id=${encodeURIComponent(prescriptionId)}`
          : `/visit?id=${encodeURIComponent(visitId)}`,
      };
      return this.notifications.addToInboxes(accountIds, notification, tx);
    });
    await this.notifications.push(messages);
    if (!roomId) return;
    // Everything is saved, and the room ends by itself in any case.
    await this.video.endRoom(roomId).catch((error: unknown) => {
      this.logger.warn({ err: error }, 'Could not end a video room');
    });
  }

  /** Throws unless both have been in the call. */
  private async requireCall({ visit, appointment }: Found): Promise<VideoVisit> {
    const { status } = appointment;
    if (visit.doctorMissedAt || (!isLive(status) && status !== 'completed')) throw visitOver();
    const seen = await this.attendance.refresh(visit);
    if (seen.patientJoinedAt && seen.doctorJoinedAt) return seen;
    throw apiError(
      HttpStatus.CONFLICT,
      'CALL_NOT_STARTED',
      'This is possible once you and the patient have joined the call.',
    );
  }

  /** The same answer for a wrong key, an old link, and a visit that does not exist. */
  private async find({ visitId, key }: DoctorLink): Promise<Found> {
    const visit = await this.prisma.videoVisit.findUnique({
      where: {
        id: visitId,
        doctorKeyHash: hashKey(key),
        startsAt: { gt: new Date(Date.now() - LINK_LIFE_MS) },
      },
      include: { profile: true },
    });
    if (!visit) {
      this.logger.warn({ visitId }, 'Security: the link of a doctor to a video visit was refused');
      throw visitNotFound();
    }
    const appointment = await this.scheduling.getAppointment(visit.appointmentId);
    // It has moved, and the doctor has got a new link.
    if (
      appointment?.mode !== 'video' ||
      Date.parse(appointment.startsAt) !== visit.startsAt.getTime()
    ) {
      throw visitNotFound();
    }
    return { visit, appointment };
  }

  private async describe({ visit, appointment }: Found): Promise<DoctorVisit> {
    const { profile } = visit;
    const { opensAt, closesAt } = videoTimes(visit.startsAt);
    const now = new Date();
    let state: DoctorVisit['state'] = now < opensAt ? 'early' : 'open';
    if (!isLive(appointment.status) || visit.outcomeSavedAt || closesAt < now) state = 'over';
    // Nobody can write notes for these two.
    if (['cancelled', 'no-show'].includes(appointment.status)) state = 'cancelled';
    if (visit.doctorMissedAt) state = 'missed';
    return {
      startsAt: visit.startsAt.toISOString(),
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      state,
      patient: {
        name: profile.fullName,
        age: ageInYears(profile.dateOfBirth.toISOString().slice(0, 10)),
        gender: profile.gender.toLowerCase() as DoctorVisit['patient']['gender'],
        hospitalId: profile.hisPatientId,
      },
      accountHolder: await this.accountHolder(visit),
      isIdentityConfirmed: visit.identityConfirmedAt !== null,
      isOutcomeSaved: visit.outcomeSavedAt !== null,
    };
  }

  private async accountHolder({ joinedAccountId: accountId, profileId }: VideoVisit) {
    if (!accountId) return null;
    const links = await this.prisma.profileLink.findMany({
      where: { accountId, endedAt: null, OR: [{ relationship: 'SELF' }, { profileId }] },
      include: { profile: true },
    });
    const holder = links.find(({ relationship }) => relationship === 'SELF')?.profile;
    const link = links.find((item) => item.profileId === profileId);
    if (!holder || !link || link.relationship === 'SELF') return null;
    return { name: holder.fullName, relationship: link.relationship.toLowerCase() };
  }

  private async log(
    { visit, appointment }: Found,
    action: `video_visit.${string}`,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.audit.record(
      {
        actor: { type: 'STAFF', id: appointment.doctorId },
        action,
        profileId: visit.profileId,
        entity: { type: 'appointment', id: visit.appointmentId },
      },
      tx,
    );
  }
}

export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
