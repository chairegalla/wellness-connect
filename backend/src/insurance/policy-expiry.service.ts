import { Injectable, Logger } from '@nestjs/common';
import { DAY_MS, indianDate, startOfIndianDay } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import { ProfileNotificationService } from '../notifications/profile-notification.service.js';
import { PolicyStatusService, type PolicyWithPatient } from './policy-status.service.js';

/** Asks patients to update a policy that has expired, once. */
@Injectable()
export class PolicyExpiryService {
  private readonly logger = new Logger(PolicyExpiryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly states: PolicyStatusService,
    private readonly notifications: ProfileNotificationService,
  ) {}

  /** One that fails does not hold up the others, and is tried again in the next run. */
  async notifyExpired(): Promise<void> {
    const policies = await this.prisma.insurancePolicy.findMany({
      where: { expiryNoticeAt: null, validTo: { lt: new Date(indianDate(Date.now())) } },
      include: { profile: { select: { hisPatientId: true, fullName: true } } },
    });
    let failed = 0;
    for (const policy of policies) {
      try {
        // The insurance desk may know that it was renewed.
        const { status } = await this.states.stateOf(policy);
        if (status === 'expired') await this.notify(policy, policy.profile.fullName);
      } catch (error) {
        failed += 1;
        this.logger.error({ err: error, policyId: policy.id }, 'Policy expiry not announced');
      }
    }
    if (failed > 0) throw new Error(`${failed} expired policies could not be announced`);
  }

  private async notify(
    { id, profileId, validTo }: PolicyWithPatient,
    fullName: string,
  ): Promise<void> {
    const expiredAt = new Date(startOfIndianDay(validTo.getTime()) + DAY_MS);
    const messages = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.insurancePolicy.updateMany({
        where: { id, validTo, expiryNoticeAt: null },
        data: { expiryNoticeAt: new Date() },
      });
      // Another run was faster, or the patient has just updated it.
      if (count === 0) return [];
      const accountIds = await this.notifications.recipients(profileId, expiredAt, tx);
      const notification = {
        profileId,
        category: 'INSURANCE' as const,
        title: 'Insurance policy expired',
        body: `${fullName} · Open the app to update it`,
        deepLink: `/policy?id=${id}`,
      };
      return this.notifications.addToInboxes(accountIds, notification, tx);
    });
    await this.notifications.push(messages);
  }
}
