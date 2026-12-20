import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { DAY_MS } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { HospitalChange as HospitalChangeRow, Profile } from '../generated/prisma/client.js';
import {
  SchedulingPort,
  type HisAppointment,
  type HospitalChange,
} from '../integrations/ports/scheduling.port.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import { AppointmentListService, type AppointmentDetails } from './appointment-list.service.js';
import { ChangeService } from './change.service.js';
import { NoShowService } from './no-show.service.js';
import { NoticeService, formatTime } from './notice.service.js';
import { ReminderService } from './reminder.service.js';
import { videoTimes } from './video-window.js';

const FEED = 'appointments';
/** Read again each time, for changes that the hospital system showed a little late. */
const OVERLAP_MS = 5 * 60_000;

const REASONS: Record<HospitalChange['reason'], string | undefined> = {
  'doctor-unavailable': 'The doctor is not available',
  'branch-closed': 'The branch is closed',
  other: undefined,
};

/**
 * Follows what happens to appointments in the hospital system. When the hospital cancels or moves
 * one, the patient is told, and refunded or asked to accept. Appointments booked outside the app
 * get reminders. Everything here can be repeated: `hospital_changes` says what has been told.
 */
@Injectable()
export class HospitalChangeService {
  private readonly logger = new Logger(HospitalChangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scheduling: SchedulingPort,
    private readonly sms: SmsSender,
    private readonly changes: ChangeService,
    private readonly reminders: ReminderService,
    private readonly noShows: NoShowService,
    private readonly notices: NoticeService,
    private readonly list: AppointmentListService,
  ) {}

  /** Handles everything that changed since the last time, and the patients who are new here. */
  async sync(): Promise<void> {
    const syncedAt = new Date();
    const position = await this.prisma.syncPosition.findUnique({ where: { name: FEED } });
    const last = position?.syncedAt.getTime() ?? syncedAt.getTime() - DAY_MS;

    let failed = 0;
    for (const { profile, appointment } of await this.changedSince(new Date(last - OVERLAP_MS))) {
      try {
        await this.handle(profile, appointment);
      } catch (error) {
        failed += 1;
        this.logger.error({ err: error }, 'Could not handle a changed appointment');
      }
    }
    failed += await this.sendTexts();
    // The same changes are read again next time, so one that fails holds up none of the others.
    if (failed > 0) throw new Error(`${failed} appointment changes are still to be handled`);
    await this.prisma.syncPosition.upsert({
      where: { name: FEED },
      create: { name: FEED, syncedAt },
      update: { syncedAt },
    });
  }

  /** The patient agrees to the time that the hospital moved the appointment to. */
  async accept(
    accountId: string,
    profileId: string,
    appointmentId: string,
    startsAt: string,
  ): Promise<AppointmentDetails> {
    const appointment = await this.changes.ownAppointment(profileId, appointmentId);
    // Never agree to a time that the patient has not seen.
    if (
      appointment.status !== 'booked' ||
      appointment.hospitalChange?.kind !== 'moved' ||
      Date.parse(appointment.startsAt) !== Date.parse(startsAt)
    ) {
      throw apiError(
        HttpStatus.CONFLICT,
        'APPOINTMENT_CHANGED',
        'This appointment has changed. Please look at it again.',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      if (!(await this.changes.answerMove(profileId, appointment, tx))) return;
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'appointment.move_accepted',
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
    });
    return (await this.list.describe([appointment]))[0]!;
  }

  private async changedSince(
    since: Date,
  ): Promise<{ profile: Profile; appointment: HisAppointment }[]> {
    const changed = await this.scheduling.listChangedAppointments(since.toISOString());
    const profiles = await this.prisma.profile.findMany({
      where: { hisPatientId: { in: [...new Set(changed.map(({ patientId }) => patientId))] } },
    });
    const byPatient = new Map(profiles.map((profile) => [profile.hisPatientId, profile]));
    const found = new Map<string, { profile: Profile; appointment: HisAppointment }>();
    for (const appointment of changed) {
      const profile = byPatient.get(appointment.patientId);
      if (profile) found.set(appointment.appointmentId, { profile, appointment });
    }
    // What was booked before the patient came to the app is not among the changes.
    const joined = await this.prisma.profile.findMany({ where: { createdAt: { gte: since } } });
    for (const profile of joined) {
      for (const appointment of await this.scheduling.listAppointments(profile.hisPatientId)) {
        found.set(appointment.appointmentId, { profile, appointment });
      }
    }
    return [...found.values()];
  }

  private async handle(profile: Profile, appointment: HisAppointment): Promise<void> {
    const { status, hospitalChange: change } = appointment;
    if (status === 'booked') {
      await this.reminders.follow(profile.id, appointment);
      // Also for a video consultation that was booked outside the app.
      if (videoTimes(appointment.startsAt).closesAt > new Date()) {
        await this.noShows.plan(profile.id, appointment);
      }
    }
    // Patients who joined later have not seen the appointment as it was before.
    if (!change || Date.parse(change.changedAt) < profile.createdAt.getTime()) return;
    if (status === (change.kind === 'moved' ? 'booked' : 'cancelled')) {
      await this.tell(profile.id, appointment, change);
    }
  }

  private async tell(
    profileId: string,
    appointment: HisAppointment,
    { kind, reason, changedAt: changedTime }: HospitalChange,
  ): Promise<void> {
    const { appointmentId } = appointment;
    const changedAt = new Date(changedTime);
    const told = await this.prisma.hospitalChange.findUnique({
      where: { appointmentId_changedAt: { appointmentId, changedAt } },
    });
    if (told) return;

    const isCancelled = kind === 'cancelled';
    // Before the row: once that is there, nobody looks at this change again.
    if (isCancelled) await this.changes.refundCancelled(appointmentId);
    const parts = [
      await this.notices.describe(appointment),
      REASONS[reason],
      isCancelled
        ? 'Open the app to see other times.'
        : 'Please accept the new time, or cancel with a full refund.',
    ];
    const message = {
      title: `Appointment ${kind} by the hospital`,
      body: parts.filter(Boolean).join(' · '),
    };
    const messages = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs adds the row.
      const { count } = await tx.hospitalChange.createMany({
        data: [{ appointmentId, changedAt, profileId, kind: isCancelled ? 'CANCELLED' : 'MOVED' }],
        skipDuplicates: true,
      });
      if (count === 0) return [];
      if (isCancelled) {
        await this.reminders.drop(appointmentId, tx);
        await this.noShows.drop(appointmentId, tx);
      }
      await this.audit.record(
        {
          actor: { type: 'SYSTEM', id: 'hospital-changes' },
          action: `appointment.${kind}_by_hospital`,
          profileId,
          entity: { type: 'appointment', id: appointmentId },
        },
        tx,
      );
      return this.notices.addToInboxes(profileId, appointmentId, message, tx);
    });
    await this.notices.push(messages);
  }

  /** Sends the texts that are still to be sent, and returns how many failed. */
  private async sendTexts(): Promise<number> {
    const changes = await this.prisma.hospitalChange.findMany({
      where: { textedAt: null, answeredAt: null },
      orderBy: { createdAt: 'asc' },
    });
    let failed = 0;
    for (const change of changes) {
      try {
        await this.sendText(change);
      } catch (error) {
        failed += 1;
        this.logger.error({ err: error }, 'Could not text an appointment change');
      }
    }
    return failed;
  }

  /** If it fails halfway, some accounts get the text twice, which is better than never. */
  private async sendText({
    id,
    appointmentId,
    profileId,
    kind,
    changedAt,
  }: HospitalChangeRow): Promise<void> {
    const appointment = await this.scheduling.getAppointment(appointmentId);
    const lastChange = appointment?.hospitalChange;
    // After a long outage the text could be wrong, or about something long past.
    if (
      appointment &&
      lastChange &&
      appointment.status === (kind === 'MOVED' ? 'booked' : 'cancelled') &&
      Date.parse(lastChange.changedAt) === changedAt.getTime() &&
      Date.parse(appointment.startsAt) > Date.now()
    ) {
      const doctor = await this.scheduling.getDoctor(appointment.doctorId);
      const values = {
        doctor: doctor?.name ?? 'the doctor',
        time: formatTime(appointment.startsAt),
      };
      const links = await this.prisma.profileLink.findMany({
        where: { profileId, endedAt: null },
        include: { account: true },
      });
      const template = kind === 'MOVED' ? 'appointment-moved' : 'appointment-cancelled';
      for (const { account } of links) {
        if (account.mobile) await this.sms.send({ mobile: account.mobile, template, values });
      }
    }
    await this.prisma.hospitalChange.update({ where: { id }, data: { textedAt: new Date() } });
  }
}
