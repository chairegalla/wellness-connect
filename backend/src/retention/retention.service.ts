import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { DAY_MS } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { ProfileErasureService } from '../profile/profile-erasure.service.js';

/**
 * For how many days each kind of data is kept ("Data retention" in the security-privacy spec).
 * Other data deletes itself: one-time codes expire in Redis within the hour, the files of exports
 * after 7 days, and the data of a deleted account after 30 days.
 */
export const RETENTION_DAYS = {
  notifications: 90,
  problemReports: 365,
  /** Counted from when a session was closed, or could no longer be used. */
  sessions: 365,
  /** People whom no account is linked to any more. */
  unlinkedProfiles: 30,
};
type Kind = keyof typeof RETENTION_DAYS;

/** Deletes what has been kept long enough. Safe to repeat. */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);
  private readonly steps: Record<Kind, (before: Date) => Promise<number>> = {
    notifications: async (before) =>
      (await this.prisma.notification.deleteMany({ where: { createdAt: { lt: before } } })).count,
    problemReports: async (before) =>
      (await this.prisma.problemReport.deleteMany({ where: { createdAt: { lt: before } } })).count,
    sessions: async (before) => {
      const closed = [{ endedAt: { lt: before } }, { endedAt: null, expiresAt: { lt: before } }];
      return (await this.prisma.session.deleteMany({ where: { OR: closed } })).count;
    },
    unlinkedProfiles: (before) => this.eraseUnlinked(before),
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly erasure: ProfileErasureService,
  ) {}

  /** A step that fails does not hold up the others, but the job then counts as failed. */
  async run(): Promise<void> {
    const deleted: Partial<Record<Kind, number>> = {};
    const errors: unknown[] = [];
    for (const [kind, days] of Object.entries(RETENTION_DAYS) as [Kind, number][]) {
      try {
        deleted[kind] = await this.steps[kind](new Date(Date.now() - days * DAY_MS));
      } catch (error) {
        this.logger.error({ err: error, kind }, 'Old data was not deleted');
        errors.push(error);
      }
    }
    this.logger.log({ deleted }, 'Old data was deleted');
    if (errors.length > 0) throw new AggregateError(errors, 'Some old data was not deleted');
  }

  private async eraseUnlinked(before: Date): Promise<number> {
    const unlinked = unlinkedSince(before);
    const candidates = await this.prisma.profile.findMany({
      where: unlinked,
      select: { id: true },
    });
    let erased = 0;
    for (const { id } of candidates) {
      erased += await this.prisma.$transaction(async (tx) => {
        await this.erasure.lock([id], tx);
        // Asked again: someone may have added this person a moment ago.
        const count = await this.erasure.erase({ id, ...unlinked }, tx);
        if (count > 0) {
          await this.audit.record(
            {
              actor: { type: 'SYSTEM', id: 'retention' },
              action: 'profile.erased',
              entity: { type: 'profile', id },
            },
            tx,
          );
        }
        return count;
      });
    }
    return erased;
  }
}

/** With nothing open, such as an order on its way or money that still has to go back. */
function unlinkedSince(before: Date): Prisma.ProfileWhereInput {
  return {
    createdAt: { lt: before },
    links: {
      none: {
        // The data of a deleted account has its own 30 days, after which its links are gone.
        OR: [{ endedAt: null }, { endedAt: { gte: before } }, { account: { status: 'DISABLED' } }],
      },
    },
    pharmacyOrders: { none: { status: { notIn: ['DELIVERED', 'CANCELLED'] } } },
    paymentAttempts: { none: { OR: [{ status: 'PENDING' }, { status: 'PAID', outcome: null }] } },
  };
}
