import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { AuditService } from '../audit/audit.service.js';
import { latestAdultBirthDate } from '../config/age.js';
import { PrismaService } from '../database/prisma.service.js';
import { SmsSender } from '../integrations/ports/sms.port.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';
import { consentDeadline } from './adulthood.js';
import { FAMILY_CONSENTS, MEMBER, needsConsent } from './family.service.js';

export const ADULTHOOD_QUEUE = 'family-adulthood';

/** What happens by itself when a family member turns 18. See "Turning 18" in `docs/auth.md`. */
@Injectable()
export class AdulthoodService {
  constructor(
    @InjectQueue(ADULTHOOD_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly sms: SmsSender,
  ) {}

  /** Starts a job for every link that needs a notice, or whose deadline has passed. */
  async sweep(): Promise<void> {
    const adults = await this.prisma.profileLink.findMany({
      where: {
        endedAt: null,
        relationship: { not: 'SELF' },
        profile: {
          dateOfBirth: { lte: new Date(latestAdultBirthDate()) },
          consents: { some: { type: 'GUARDIAN', withdrawnAt: null } },
        },
        // A number can become known after the notice, for example when the member registers.
        OR: [{ adultNoticeAt: null }, { consentDueAt: null, profile: { mobile: { not: null } } }],
      },
      include: MEMBER,
    });
    const overdue = await this.prisma.profileLink.findMany({
      where: { endedAt: null, consentDueAt: { lte: new Date() } },
    });
    for (const link of adults.filter(needsConsent)) await this.addJob('notice', link.id);
    for (const { id } of overdue) await this.addJob('expire', id);
  }

  /** Tells the account holder that the member is 18 and, if they can be asked, sets the deadline. */
  async announce(linkId: string): Promise<void> {
    const link = await this.prisma.profileLink.findUnique({
      where: { id: linkId, endedAt: null },
      include: MEMBER,
    });
    if (!link || !needsConsent(link)) return;
    const { accountId, profile } = link;
    const dueAt = profile.mobile ? consentDeadline(profile.dateOfBirth) : null;
    const notification: NewNotification = {
      accountId,
      category: 'ACCOUNT_SECURITY',
      title: 'A family member is now 18',
      body: dueAt
        ? `To keep your access, they must agree before ${formatDay(dueAt)}.`
        : 'Add their own mobile number when they have one, so that they can agree to your access.',
      deepLink: '/family',
    };
    const isNew = await this.prisma.$transaction(async (tx) => {
      // Only the first of two runs finds the link like this.
      const { count } = await tx.profileLink.updateMany({
        where: {
          id: linkId,
          endedAt: null,
          consentDueAt: null,
          ...(dueAt ? {} : { adultNoticeAt: null }),
        },
        data: { adultNoticeAt: new Date(), consentDueAt: dueAt },
      });
      if (count > 0) await this.notifications.addToInbox(notification, tx);
      return count > 0;
    });
    if (isNew) await this.notifications.sendPush(notification);
  }

  /**
   * Ends the access after the deadline. Safe to repeat: a repeat only sends the invitation, which
   * comes last because it can fail.
   */
  async expire(linkId: string): Promise<void> {
    const now = new Date();
    const link = await this.prisma.profileLink.findUnique({
      where: { id: linkId },
      include: {
        profile: { include: { links: { where: { relationship: 'SELF', endedAt: null } } } },
      },
    });
    if (!link) return;
    const { accountId, profileId, profile } = link;
    const notification: NewNotification = {
      accountId,
      category: 'ACCOUNT_SECURITY',
      title: 'Access to a family member has ended',
      body: 'They are 18 now and did not agree in time. They can be added again with their code.',
      deepLink: '/family',
    };
    const hasEnded = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.profileLink.updateMany({
        where: { id: linkId, endedAt: null, consentDueAt: { lte: now } },
        data: { endedAt: now, endReason: 'ADULT_CONSENT_EXPIRED' },
      });
      if (count === 0) return false;
      await tx.consent.updateMany({
        where: { accountId, profileId, type: { in: FAMILY_CONSENTS }, withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      await this.notifications.addToInbox(notification, tx);
      await this.audit.record(
        {
          actor: { type: 'SYSTEM', id: ADULTHOOD_QUEUE },
          action: 'family.adult_consent_expired',
          profileId,
        },
        tx,
      );
      return true;
    });
    if (hasEnded) await this.notifications.sendPush(notification);
    else if (link.endReason !== 'ADULT_CONSENT_EXPIRED') return;

    const mobile = profile.mobile ?? link.memberMobile;
    if (mobile && profile.links.length === 0) {
      await this.sms.send({ mobile, template: 'manage-own-records', values: {} });
    }
  }

  private async addJob(step: 'notice' | 'expire', linkId: string): Promise<void> {
    await this.queue.add(step, { linkId }, { deduplication: { id: `${step}-${linkId}` } });
  }
}

/** For example "17 March 2027". */
function formatDay(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}
