import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { RequestInfo } from '../auth/request-info.js';
import { isAdult } from '../config/age.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { ConsentType, Prisma } from '../generated/prisma/client.js';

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
  /** Whether another account manages this person too. */
  isShared: boolean;
  /** Set while someone who was added as a child, and is 18 now, has not agreed themselves. */
  adultConsent: {
    /** When the access ends. Null while the app knows no number to ask them. */
    dueAt: string | null;
    /** Where the code goes. Null if the account holder has to enter the number. */
    mobile: string | null;
  } | null;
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
      include: MEMBER,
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
      if (count === 0) throw memberNotFound();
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

export const memberNotFound = () =>
  apiError(
    HttpStatus.NOT_FOUND,
    'MEMBER_NOT_FOUND',
    'This person is not one of your family members.',
  );

/** What `memberView` and `needsConsent` have to know about a link. */
export const MEMBER = {
  profile: {
    include: {
      consents: { where: { type: 'GUARDIAN', withdrawnAt: null } },
      links: { where: { endedAt: null, relationship: { not: 'SELF' } } },
    },
  },
} satisfies Prisma.ProfileLinkInclude;
type MemberLink = Prisma.ProfileLinkGetPayload<{ include: typeof MEMBER }>;

/** Whether someone is 18 but still linked by the consent the account holder gave as a guardian. */
export function needsConsent({ accountId, profile }: MemberLink): boolean {
  return (
    isAdult(profile.dateOfBirth.toISOString().slice(0, 10)) &&
    profile.consents.some((consent) => consent.accountId === accountId)
  );
}

/** Everyone but the account holder. */
export const currentMembers = (accountId: string) =>
  ({
    accountId,
    endedAt: null,
    relationship: { not: 'SELF' },
  }) satisfies Prisma.ProfileLinkWhereInput;

export function memberView(link: MemberLink): FamilyMember {
  const { id, hisPatientId, fullName, dateOfBirth, gender, mobile, links } = link.profile;
  return {
    id,
    hisPatientId,
    fullName,
    dateOfBirth: dateOfBirth.toISOString().slice(0, 10),
    gender: gender.toLowerCase(),
    relationship: link.relationship.toLowerCase(),
    linkedAt: link.createdAt.toISOString(),
    isShared: links.some(({ accountId }) => accountId !== link.accountId),
    adultConsent: needsConsent(link)
      ? { dueAt: link.consentDueAt?.toISOString() ?? null, mobile: mobile ?? link.memberMobile }
      : null,
  };
}
