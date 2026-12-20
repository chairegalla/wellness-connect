import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { CODE_TTL_SECONDS, OtpService } from '../auth/otp.service.js';
import type { RequestInfo, PhoneInfo } from '../auth/request-info.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import { consentDeadline } from './adulthood.js';
import {
  currentMembers,
  FAMILY_CONSENT_VERSIONS,
  MEMBER,
  memberNotFound,
  needsConsent,
} from './family.service.js';

/**
 * Family members who were added as a child and are 18 now. A guardian's consent no longer counts
 * for them, so they agree themselves with a code. See "Turning 18" in `docs/auth.md`.
 */
@Injectable()
export class AdultConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
  ) {}

  /**
   * Sends a code to the member's own number. The account holder gives the number if the app does
   * not know it. From then on there is a deadline, because the member can be asked.
   */
  async sendCode(
    accountId: string,
    profileId: string,
    givenMobile: string | undefined,
    info: RequestInfo,
    phone: PhoneInfo,
  ): Promise<{ mobile: string; expiresInSeconds: number; dueAt: string }> {
    const link = await this.waitingLink(accountId, profileId);
    const mobile = link.profile.mobile ?? givenMobile ?? link.memberMobile;
    if (!mobile) throw mobileRequired();
    const guardians = await this.prisma.profileLink.count({
      where: { profileId, endedAt: null, relationship: { not: 'SELF' }, account: { mobile } },
    });
    if (guardians > 0) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'NOT_THEIR_NUMBER',
        'Enter the number of this family member, not your own or that of another guardian.',
      );
    }
    await this.otp.request(mobile, 'family-link', phone);
    const dueAt = link.consentDueAt ?? consentDeadline(link.profile.dateOfBirth);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.profileLink.updateMany({
        where: { id: link.id, endedAt: null },
        data: { memberMobile: mobile, consentDueAt: dueAt, adultNoticeAt: new Date() },
      });
      if (count === 0) throw memberNotFound();
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'family.adult_consent_requested',
          profileId,
          ...info,
        },
        tx,
      );
    });
    return { mobile, expiresInSeconds: CODE_TTL_SECONDS, dueAt: dueAt.toISOString() };
  }

  /** The member's code replaces the guardian's consent by their own, and confirms their number. */
  async approve(
    accountId: string,
    profileId: string,
    code: string,
    info: RequestInfo,
  ): Promise<void> {
    const link = await this.waitingLink(accountId, profileId);
    const mobile = link.profile.mobile ?? link.memberMobile;
    if (!mobile) throw mobileRequired();
    await this.otp.check(mobile, 'family-link', code);
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.profileLink.updateMany({
        where: { id: link.id, endedAt: null },
        data: { consentDueAt: null, memberMobile: null },
      });
      if (count === 0) throw memberNotFound();
      await tx.profile.updateMany({ where: { id: profileId, mobile: null }, data: { mobile } });
      await tx.consent.updateMany({
        where: { accountId, profileId, type: 'GUARDIAN', withdrawnAt: null },
        data: { withdrawnAt: new Date() },
      });
      await tx.consent.create({
        data: {
          accountId,
          profileId,
          type: 'FAMILY_LINK',
          textVersion: FAMILY_CONSENT_VERSIONS.familyLink,
          relationship: link.relationship,
        },
      });
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'family.adult_consent_given',
          profileId,
          ...info,
        },
        tx,
      );
    });
  }

  private async waitingLink(accountId: string, profileId: string) {
    const link = await this.prisma.profileLink.findFirst({
      where: { ...currentMembers(accountId), profileId },
      include: MEMBER,
    });
    if (!link) throw memberNotFound();
    if (!needsConsent(link)) {
      throw apiError(
        HttpStatus.CONFLICT,
        'CONSENT_NOT_NEEDED',
        'This family member does not have to agree.',
      );
    }
    return link;
  }
}

const mobileRequired = () =>
  apiError(
    HttpStatus.BAD_REQUEST,
    'MOBILE_REQUIRED',
    'Enter the mobile number of this family member.',
  );
