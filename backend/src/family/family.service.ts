import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { ConsentType, Prisma, Profile, Relationship } from '../generated/prisma/client.js';

const MAX_FAMILY_MEMBERS = 6;
/** The consents that allow a link. Withdrawing one ends the link. */
export const FAMILY_CONSENTS: ConsentType[] = ['GUARDIAN', 'FAMILY_LINK'];
/** Raise one when its text changes. */
export const FAMILY_CONSENT_VERSIONS = { guardian: '1.0', familyLink: '1.0' } as const;

export interface FamilyMember {
  id: string;
  hisPatientId: string;
  fullName: string;
  dateOfBirth: string;
  gender: string;
  relationship: string;
  /** Since when this account has had access. */
  linkedAt: string;
}

export interface Family {
  members: FamilyMember[];
  limit: number;
  /** The version of the guardian consent to show, and to send back when adding a child. */
  guardianConsentVersion: string;
}

@Injectable()
export class FamilyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(accountId: string): Promise<Family> {
    const links = await this.prisma.profileLink.findMany({
      where: currentMembers(accountId),
      include: { profile: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return {
      members: links.map(memberView),
      limit: MAX_FAMILY_MEMBERS,
      guardianConsentVersion: FAMILY_CONSENT_VERSIONS.guardian,
    };
  }

  async checkLimit(
    accountId: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    const count = await client.profileLink.count({ where: currentMembers(accountId) });
    if (count < MAX_FAMILY_MEMBERS) return;
    throw apiError(
      HttpStatus.CONFLICT,
      'FAMILY_LIMIT_REACHED',
      `You can add up to ${MAX_FAMILY_MEMBERS} family members.`,
      { limit: MAX_FAMILY_MEMBERS },
    );
  }

  /**
   * Ends this account's access to a family member and withdraws the consent behind it. Other
   * accounts keep theirs, and the hospital record is not touched.
   */
  async remove(accountId: string, profileId: string, info: RequestInfo): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.profileLink.updateMany({
        where: { ...currentMembers(accountId), profileId },
        data: { endedAt: now, endReason: 'REMOVED_BY_HOLDER' },
      });
      if (count === 0) {
        throw apiError(
          HttpStatus.NOT_FOUND,
          'MEMBER_NOT_FOUND',
          'This person is not one of your family members.',
        );
      }
      await tx.consent.updateMany({
        where: { accountId, profileId, type: { in: FAMILY_CONSENTS }, withdrawnAt: null },
        data: { withdrawnAt: now },
      });
      await this.audit.record(
        { actor: { type: 'ACCOUNT', id: accountId }, action: 'family.removed', profileId, ...info },
        tx,
      );
    });
  }
}

/** Everyone but the account holder. */
const currentMembers = (accountId: string) =>
  ({
    accountId,
    endedAt: null,
    relationship: { not: 'SELF' },
  }) satisfies Prisma.ProfileLinkWhereInput;

export function memberView(link: {
  relationship: Relationship;
  createdAt: Date;
  profile: Profile;
}): FamilyMember {
  const { id, hisPatientId, fullName, dateOfBirth, gender } = link.profile;
  return {
    id,
    hisPatientId,
    fullName,
    dateOfBirth: dateOfBirth.toISOString().slice(0, 10),
    gender: gender.toLowerCase(),
    relationship: link.relationship.toLowerCase(),
    linkedAt: link.createdAt.toISOString(),
  };
}
