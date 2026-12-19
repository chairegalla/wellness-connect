import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';
import { FAMILY_CONSENTS } from './family.service.js';

/** An account that can see the patient's data. */
export interface AccountAccess {
  id: string;
  holderName: string;
  /** What the patient is to them: `child` means that the patient is their child. */
  relationship: string;
  since: string;
}

/** The other side of a family link: who can see my data, and ending that. */
@Injectable()
export class MemberAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
  ) {}

  async list(accountId: string): Promise<AccountAccess[]> {
    const links = await this.prisma.profileLink.findMany({
      where: othersWithAccessTo(accountId),
      include: {
        account: {
          include: {
            profileLinks: {
              where: { relationship: 'SELF', endedAt: null },
              include: { profile: true },
            },
          },
        },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return links.map(({ id, relationship, createdAt, account }) => ({
      id,
      holderName: account.profileLinks[0]?.profile.fullName ?? '',
      relationship: relationship.toLowerCase(),
      since: createdAt.toISOString(),
    }));
  }

  /** Ends the access at once and tells the account that had it. */
  async revoke(accountId: string, linkId: string, info: RequestInfo): Promise<void> {
    const now = new Date();
    const notification = await this.prisma.$transaction(async (tx) => {
      const where = { ...othersWithAccessTo(accountId), id: linkId };
      const link = await tx.profileLink.findFirst({ where });
      const { count } = await tx.profileLink.updateMany({
        where,
        data: { endedAt: now, endReason: 'REVOKED_BY_MEMBER' },
      });
      if (!link || count === 0) {
        throw apiError(
          HttpStatus.NOT_FOUND,
          'ACCESS_NOT_FOUND',
          'This account has no access to your data.',
        );
      }
      const { accountId: holderId, profileId } = link;
      await tx.consent.updateMany({
        where: { accountId: holderId, profileId, type: { in: FAMILY_CONSENTS }, withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      const message: NewNotification = {
        accountId: holderId,
        category: 'ACCOUNT_SECURITY',
        title: 'Access to a family member has ended',
        body: 'They chose to end your access to their records.',
        deepLink: '/family',
      };
      await this.notifications.addToInbox(message, tx);
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'family.access_revoked',
          profileId,
          entity: { type: 'profile_link', id: linkId },
          ...info,
        },
        tx,
      );
      return message;
    });
    await this.notifications.sendPush(notification);
  }
}

/** The links of other accounts to the patient's own profile. */
const othersWithAccessTo = (accountId: string) =>
  ({
    endedAt: null,
    relationship: { not: 'SELF' },
    profile: { links: { some: { accountId, relationship: 'SELF', endedAt: null } } },
  }) satisfies Prisma.ProfileLinkWhereInput;
