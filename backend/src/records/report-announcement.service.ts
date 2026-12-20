import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { SyncPositionService } from '../database/sync-position.service.js';
import { RecordsPort, type LabReportChange } from '../integrations/ports/records.port.js';
import { ProfileNotificationService } from '../notifications/profile-notification.service.js';
import { ReportReleasePolicy } from './report-release.js';

const FEED = 'reports';

/**
 * Tells patients about reports that became final, or for a sensitive one, that the doctor
 * released. Which reports are done is in the database, so every step can be repeated.
 */
@Injectable()
export class ReportAnnouncementService {
  private readonly logger = new Logger(ReportAnnouncementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly positions: SyncPositionService,
    private readonly records: RecordsPort,
    private readonly policy: ReportReleasePolicy,
    private readonly notifications: ProfileNotificationService,
  ) {}

  /** Announces what is new in the hospital system. If one fails, the next run starts here again. */
  async announceNew(): Promise<void> {
    await this.positions.advance(FEED, async (since) => {
      const changes = await this.records.listReportChanges(since.toISOString());
      let failed = 0;
      for (const { report, profile, readySince } of await this.toAnnounce(changes)) {
        try {
          await this.announce(report, profile, readySince);
        } catch (error) {
          failed += 1;
          this.logger.error({ err: error, reportId: report.reportId }, 'Report not announced');
        }
      }
      if (failed > 0) throw new Error(`${failed} reports could not be announced`);
    });
  }

  /** The ready reports of people who use the app, without the ones that were announced. */
  private async toAnnounce(changes: LabReportChange[]) {
    const ready = changes.flatMap((report) => {
      const readySince = this.policy.readySince(report);
      return readySince ? [{ report, readySince }] : [];
    });
    if (ready.length === 0) return [];
    const [profiles, announced] = await Promise.all([
      this.prisma.profile.findMany({
        where: { hisPatientId: { in: ready.map(({ report }) => report.patientId) } },
        select: { id: true, hisPatientId: true, fullName: true },
      }),
      this.prisma.reportAnnouncement.findMany({
        where: { reportId: { in: ready.map(({ report }) => report.reportId) } },
      }),
    ]);
    const done = new Set(announced.map(({ reportId }) => reportId));
    return ready.flatMap(({ report, readySince }) => {
      const profile = profiles.find(({ hisPatientId }) => hisPatientId === report.patientId);
      return profile && !done.has(report.reportId) ? [{ report, profile, readySince }] : [];
    });
  }

  private async announce(
    report: LabReportChange,
    { id: profileId, fullName }: { id: string; fullName: string },
    readySince: Date,
  ): Promise<void> {
    const { reportId, title } = report;
    // Shown on locked phones. The name of a sensitive test would give it away.
    const about = this.policy.isSensitive(report) ? 'Open the app to see it' : title;
    const messages = await this.prisma.$transaction(async (tx) => {
      // Nobody is told about reports from before they were linked to the person.
      const accountIds = await this.notifications.recipients(profileId, readySince, tx);
      if (accountIds.length === 0) return [];
      const { count } = await tx.reportAnnouncement.createMany({
        data: [{ reportId, profileId }],
        skipDuplicates: true,
      });
      // Another run was faster.
      if (count === 0) return [];
      const notification = {
        profileId,
        category: 'REPORTS' as const,
        title: 'New report',
        body: `${fullName} · ${about}`,
        deepLink: `/report?id=${encodeURIComponent(reportId)}`,
      };
      return this.notifications.addToInboxes(accountIds, notification, tx);
    });
    await this.notifications.push(messages);
  }
}
