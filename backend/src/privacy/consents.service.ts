import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { POLICY_VERSIONS } from '../auth/account.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { FAMILY_CONSENTS, FamilyService } from '../family/family.service.js';
import type { ConsentType } from '../generated/prisma/client.js';

export interface ConsentView {
  id: string;
  type: ConsentType;
  textVersion: string;
  grantedAt: string;
  withdrawnAt: string | null;
  /** The family member it is about. Null when it is about the patient. */
  personName: string | null;
}

@Injectable()
export class ConsentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly family: FamilyService,
  ) {}

  /** Every consent the patient has given, newest first. */
  async list(accountId: string): Promise<ConsentView[]> {
    const consents = await this.prisma.consent.findMany({
      where: { accountId },
      include: { profile: { include: { links: { where: { accountId, relationship: 'SELF' } } } } },
      orderBy: [{ grantedAt: 'desc' }, { id: 'desc' }],
    });
    return consents.map(({ id, type, textVersion, grantedAt, withdrawnAt, profile }) => ({
      id,
      type,
      textVersion,
      grantedAt: grantedAt.toISOString(),
      withdrawnAt: withdrawnAt?.toISOString() ?? null,
      personName: profile && profile.links.length === 0 ? profile.fullName : null,
    }));
  }

  /**
   * Gives or withdraws the consent to promotional messages, the only one the app works without.
   * Withdrawing a required consent means deleting the account.
   */
  async setPromotions(accountId: string, accepted: boolean, info: RequestInfo): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // One change at a time, so that two taps do not record the consent twice.
      await tx.$queryRaw`SELECT "id" FROM "accounts" WHERE "id" = ${accountId}::uuid FOR UPDATE`;
      const current = { accountId, type: 'PROMOTIONS' as const, withdrawnAt: null };
      const isAccepted = (await tx.consent.count({ where: current })) > 0;
      if (isAccepted === accepted) return;
      if (accepted) {
        await tx.consent.create({
          data: { accountId, type: 'PROMOTIONS', textVersion: POLICY_VERSIONS.privacy },
        });
      } else {
        await tx.consent.updateMany({ where: current, data: { withdrawnAt: new Date() } });
      }
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: accepted ? 'consent.given' : 'consent.withdrawn',
          metadata: { type: 'PROMOTIONS' },
          ...info,
        },
        tx,
      );
    });
  }

  /** Withdraws the consent behind a family link, which ends the link. */
  async withdrawFamilyConsent(accountId: string, id: string, info: RequestInfo): Promise<void> {
    const consent = await this.prisma.consent.findFirst({
      where: { id, accountId, type: { in: FAMILY_CONSENTS }, withdrawnAt: null },
    });
    if (!consent?.profileId) {
      throw apiError(
        HttpStatus.NOT_FOUND,
        'CONSENT_NOT_FOUND',
        'This consent cannot be withdrawn here, or already was.',
      );
    }
    await this.family.remove(accountId, consent.profileId, info);
  }
}
