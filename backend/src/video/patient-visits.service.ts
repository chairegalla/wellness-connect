import { HttpStatus, Injectable } from '@nestjs/common';
import { ChangeService } from '../appointments/change.service.js';
import { NoShowService } from '../appointments/no-show.service.js';
import { VideoAttendanceService } from '../appointments/video-attendance.service.js';
import { isLive, videoTimes } from '../appointments/video-window.js';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { VideoVisit } from '../generated/prisma/client.js';
import type { HisAppointment } from '../integrations/ports/scheduling.port.js';
import type { Viewer } from '../records/record-access.service.js';
import { visitNotFound, VisitRoomService } from './visit-room.service.js';

/** The text that the patient agrees to. A new version needs new consents. */
export const TELEMEDICINE_CONSENT_VERSION = '1.0';

export interface PatientVisit {
  appointmentId: string;
  /** `missed-by-doctor` until the patient has chosen another time or a refund. */
  state: 'early' | 'open' | 'missed-by-doctor' | 'over';
  opensAt: string;
  closesAt: string;
  consentVersion: string;
  hasConsented: boolean;
  /** The doctor's notes and prescription, in the patient's records. Null when there are none yet. */
  visitId: string | null;
  prescriptionId: string | null;
}

interface Found {
  appointment: HisAppointment;
  /** Null for one from before the patient came to the app. */
  visit: VideoVisit | null;
}

/** The patient's side of a video consultation. */
@Injectable()
export class PatientVisitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly changes: ChangeService,
    private readonly noShows: NoShowService,
    private readonly attendance: VideoAttendanceService,
    private readonly rooms: VisitRoomService,
  ) {}

  async get(viewer: Viewer, appointmentId: string): Promise<PatientVisit> {
    return this.describe(viewer, await this.find(viewer, appointmentId));
  }

  /** Records the consent of the account holder, for the patient or for a family member. */
  async consent(viewer: Viewer, appointmentId: string, textVersion: string): Promise<PatientVisit> {
    const { accountId, profileId, info } = viewer;
    const found = await this.find(viewer, appointmentId);
    this.rooms.requireNotOver(found.visit, found.appointment);
    if (textVersion !== TELEMEDICINE_CONSENT_VERSION) throw consentRequired();
    await this.prisma.$transaction(async (tx) => {
      const { relationship } = await tx.profileLink.findFirstOrThrow({
        where: { accountId, profileId, endedAt: null },
      });
      const referenceId = appointmentId;
      const type = 'TELEMEDICINE' as const;
      // An older text no longer counts, and only one consent may be in force.
      await tx.consent.updateMany({
        where: {
          accountId,
          type,
          referenceId,
          withdrawnAt: null,
          textVersion: { not: textVersion },
        },
        data: { withdrawnAt: new Date() },
      });
      // Two taps record it once.
      const { count } = await tx.consent.createMany({
        data: [{ accountId, profileId, type, textVersion, relationship, referenceId }],
        skipDuplicates: true,
      });
      if (count === 0) return;
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'consent.given',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
          metadata: { type, textVersion },
          ...info,
        },
        tx,
      );
    });
    return this.describe(viewer, found);
  }

  /** A token for the room, for someone who has agreed to this consultation. */
  async join(viewer: Viewer, appointmentId: string) {
    const { accountId, profileId, info } = viewer;
    const { appointment, visit } = await this.find(viewer, appointmentId);
    this.rooms.requireOpen(visit, appointment);
    if (!(await this.hasConsented(viewer, appointmentId))) throw consentRequired();
    // Never the name: the video provider does not need it.
    const { roomUrl, token, expiresAt } = await this.rooms.createToken(
      visit!,
      'patient',
      'Patient',
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.videoVisit.update({
        where: { id: visit!.id },
        data: { joinedAccountId: accountId },
      });
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'video_visit.token_issued',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
          ...info,
        },
        tx,
      );
    });
    return { roomUrl, token, expiresAt };
  }

  private async find({ profileId }: Viewer, appointmentId: string): Promise<Found> {
    const appointment = await this.changes.ownAppointment(profileId, appointmentId);
    if (appointment.mode !== 'video') throw visitNotFound();
    let visit = await this.attendance.find(appointment);
    const { closesAt } = videoTimes(appointment.startsAt);
    if (!visit && isLive(appointment.status) && closesAt > new Date()) {
      // Booked or moved outside the app a moment ago.
      await this.noShows.plan(profileId, appointment);
      visit = await this.attendance.find(appointment);
    }
    return { appointment, visit };
  }

  private async describe(viewer: Viewer, { appointment, visit }: Found): Promise<PatientVisit> {
    const { appointmentId, status, startsAt } = appointment;
    const { opensAt, closesAt } = videoTimes(startsAt);
    const now = new Date();
    let state: PatientVisit['state'] = now < opensAt ? 'early' : 'open';
    if (!visit || !isLive(status) || visit.outcomeSavedAt || closesAt < now) state = 'over';
    if (visit?.doctorMissedAt && isLive(status)) state = 'missed-by-doctor';
    return {
      appointmentId,
      state,
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      consentVersion: TELEMEDICINE_CONSENT_VERSION,
      hasConsented: await this.hasConsented(viewer, appointmentId),
      visitId: visit?.hisVisitId ?? null,
      prescriptionId: visit?.prescriptionId ?? null,
    };
  }

  private async hasConsented({ accountId, profileId }: Viewer, referenceId: string) {
    const consents = await this.prisma.consent.count({
      where: {
        accountId,
        profileId,
        type: 'TELEMEDICINE',
        referenceId,
        textVersion: TELEMEDICINE_CONSENT_VERSION,
        withdrawnAt: null,
      },
    });
    return consents > 0;
  }
}

function consentRequired() {
  return apiError(
    HttpStatus.CONFLICT,
    'CONSENT_REQUIRED',
    'Please agree to the video consultation first.',
    { currentVersions: { telemedicine: TELEMEDICINE_CONSENT_VERSION } },
  );
}
