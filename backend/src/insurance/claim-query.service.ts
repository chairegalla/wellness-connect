import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { SyncPositionService } from '../database/sync-position.service.js';
import { InsurancePort, type ClaimChange } from '../integrations/ports/insurance.port.js';
import { ProfileNotificationService } from '../notifications/profile-notification.service.js';

const FEED = 'claims';

interface OpenQuery {
  claimId: string;
  raisedAt: Date;
  profile: { id: string; fullName: string };
}

/**
 * Tells patients that an insurer has a question about a claim. Which questions are done is in the
 * database, so every step can be repeated.
 */
@Injectable()
export class ClaimQueryService {
  private readonly logger = new Logger(ClaimQueryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly positions: SyncPositionService,
    private readonly insurance: InsurancePort,
    private readonly notifications: ProfileNotificationService,
  ) {}

  /** Announces what is new at the insurance desk. If one fails, the next run starts here again. */
  async announceNew(): Promise<void> {
    await this.positions.advance(FEED, async (since) => {
      const changes = await this.insurance.listClaimChanges(since.toISOString());
      let failed = 0;
      for (const query of await this.openQueries(changes)) {
        try {
          await this.announce(query);
        } catch (error) {
          failed += 1;
          this.logger.error({ err: error, claimId: query.claimId }, 'Claim query not announced');
        }
      }
      if (failed > 0) throw new Error(`${failed} claim queries could not be announced`);
    });
  }

  /** The questions to people who use the app. */
  private async openQueries(changes: ClaimChange[]): Promise<OpenQuery[]> {
    const open = changes.flatMap(({ claimId, patientId, queryRaisedAt }) =>
      queryRaisedAt ? [{ claimId, patientId, raisedAt: new Date(queryRaisedAt) }] : [],
    );
    if (open.length === 0) return [];
    const profiles = await this.prisma.profile.findMany({
      where: { hisPatientId: { in: open.map(({ patientId }) => patientId) } },
      select: { id: true, hisPatientId: true, fullName: true },
    });
    return open.flatMap(({ claimId, patientId, raisedAt }) => {
      const profile = profiles.find(({ hisPatientId }) => hisPatientId === patientId);
      return profile ? [{ claimId, raisedAt, profile }] : [];
    });
  }

  private async announce({ claimId, raisedAt, profile }: OpenQuery): Promise<void> {
    const { id: profileId, fullName } = profile;
    const messages = await this.prisma.$transaction(async (tx) => {
      // Nobody is told about questions from before they were linked to the person.
      const accountIds = await this.notifications.recipients(profileId, raisedAt, tx);
      if (accountIds.length === 0) return [];
      const { count } = await tx.claimQueryNotice.createMany({
        data: [{ claimId, raisedAt, profileId }],
        skipDuplicates: true,
      });
      // Announced before.
      if (count === 0) return [];
      // Shown on locked phones, so without the question: it can be about the treatment.
      const notification = {
        profileId,
        category: 'INSURANCE' as const,
        title: 'Your insurer has a question',
        body: `${fullName} · Open the app to read and answer it`,
        deepLink: `/claim?id=${encodeURIComponent(claimId)}`,
      };
      return this.notifications.addToInboxes(accountIds, notification, tx);
    });
    await this.notifications.push(messages);
  }
}
