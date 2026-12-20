import { Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';

/** Erases the app data of an account, 30 days after its deletion was requested. Safe to repeat. */
@Injectable()
export class AccountErasureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: FileStorage,
  ) {}

  /**
   * What stays: the audit log, the payments and refunds, and this account's row with no personal
   * data in it. Its random ID then works as a pseudonym: nothing leads from it to a person.
   */
  async erase(requestId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      // Also makes a second run at the same moment wait here, and then find nothing to do.
      const { count } = await tx.dataRequest.updateMany({
        where: { id: requestId, type: 'DELETION', status: 'IN_PROGRESS', dueAt: { lte: now } },
        data: { status: 'COMPLETED', completedAt: now },
      });
      if (count === 0) return;
      const { accountId } = await tx.dataRequest.findUniqueOrThrow({ where: { id: requestId } });

      const links = await tx.profileLink.findMany({ where: { accountId } });
      const profileIds = links.map(({ profileId }) => profileId);
      // Nobody can be linked to these profiles until this is done, so the check below stays true.
      await tx.$queryRaw`
        SELECT "id" FROM "profiles" WHERE "id" = ANY(${profileIds}::uuid[]) ORDER BY "id" FOR UPDATE`;
      // A profile stays while another account uses it, or waits for its own 30 days to pass.
      const unused: Prisma.ProfileWhereInput = {
        id: { in: profileIds },
        links: {
          none: {
            accountId: { not: accountId },
            OR: [{ endedAt: null }, { account: { status: 'DISABLED' } }],
          },
        },
      };
      // The files go first: if that fails, the rows are still there for the next try to find them.
      const policies = await tx.insurancePolicy.findMany({ where: { profile: unused } });
      for (const { cardFrontKey, cardBackKey } of policies) {
        await this.storage.delete(cardFrontKey);
        await this.storage.delete(cardBackKey);
      }
      const uploads = await tx.prescriptionUpload.findMany({ where: { profile: unused } });
      for (const { fileKey } of uploads) await this.storage.delete(fileKey);
      // Deletes their medicines, dose logs, insurance policies, pharmacy orders, video
      // visits, consents and notifications too.
      const profiles = await tx.profile.deleteMany({ where: unused });

      const ofAccount = { where: { accountId } };
      await tx.profileLink.deleteMany(ofAccount);
      await tx.consent.deleteMany(ofAccount);
      await tx.appointmentHold.deleteMany(ofAccount);
      await tx.session.deleteMany(ofAccount);
      await tx.deviceToken.deleteMany(ofAccount);
      await tx.notification.deleteMany(ofAccount);
      await tx.notificationPreference.deleteMany(ofAccount);
      await tx.problemReport.deleteMany(ofAccount);
      // A profile that stays has a name, so the payments may not lead to it.
      await tx.paymentAttempt.updateMany({ ...ofAccount, data: { profileId: null } });
      await tx.videoVisit.updateMany({
        where: { joinedAccountId: accountId },
        data: { joinedAccountId: null },
      });
      await tx.account.update({
        where: { id: accountId },
        data: { status: 'ERASED', erasedAt: now, mobile: null, language: 'en' },
      });
      await this.audit.record(
        {
          actor: { type: 'SYSTEM', id: 'account-deletion' },
          action: 'account.erased',
          entity: { type: 'account', id: accountId },
          metadata: { profilesErased: profiles.count },
        },
        tx,
      );
    });
  }
}
