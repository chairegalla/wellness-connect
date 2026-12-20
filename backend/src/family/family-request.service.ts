import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { GENDER, HospitalRecordService, needsReview } from '../auth/hospital-record.service.js';
import { OtpService } from '../auth/otp.service.js';
import type { RequestInfo, PhoneInfo } from '../auth/request-info.js';
import { isAdult } from '../config/age.js';
import { apiError } from '../config/api-error.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Relationship } from '../generated/prisma/client.js';
import {
  HisPatientPort,
  type HisPatient,
  type Sex,
} from '../integrations/ports/his-patient.port.js';
import type { OtpPurpose } from '../integrations/ports/otp.port.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';
import { RedisService } from '../redis/redis.service.js';
import {
  FAMILY_CONSENT_VERSIONS,
  FamilyService,
  MEMBER,
  memberView,
  type FamilyMember,
} from './family.service.js';
import { isSameName } from './names.js';

/** How long the approvals may take. */
const REQUEST_TTL_SECONDS = 10 * 60;

export interface NewFamilyMember {
  fullName: string;
  /** An ISO date. */
  dateOfBirth: string;
  gender: Sex;
  relationship: Lowercase<Exclude<Relationship, 'SELF'>>;
  /** An adult's own number. For a child, the number the hospital has, if it is not the holder's. */
  mobile?: string;
  /** Where to register someone who has no hospital record yet. The main branch if not given. */
  branchId?: string;
  /** Needed for a child: the version of the consent that the parent or guardian accepted. */
  guardianConsentVersion?: string;
}

/** Someone who still has to approve, by entering the code sent to their number. */
export interface Approval {
  /** `you` is the account holder, and `number-owner` whoever holds the number that was given. */
  approver: 'you' | 'number-owner';
  mobile: string;
}

interface PendingRequest {
  person: NewFamilyMember;
  holderMobile: string;
  approvals: Approval[];
}

const PURPOSES: Record<Approval['approver'], OtpPurpose> = {
  you: 'family-confirm',
  'number-owner': 'family-link',
};

/**
 * Adds family members. Knowing someone's name, birth date and number is not enough to see their
 * records: a record is only looked up by the account holder's own number, and by a number whose
 * owner has entered a code. Until then the request is kept in Redis, so that the details cannot
 * change between the approval and the link.
 */
@Injectable()
export class FamilyRequestService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
    private readonly family: FamilyService,
    private readonly hisPatients: HisPatientPort,
    private readonly records: HospitalRecordService,
    private readonly notifications: NotificationService,
  ) {}

  async start(
    accountId: string,
    person: NewFamilyMember,
  ): Promise<{ id: string; expiresInSeconds: number; nextApproval: Approval }> {
    const isChild = !isAdult(person.dateOfBirth);
    if (isChild && person.guardianConsentVersion !== FAMILY_CONSENT_VERSIONS.guardian) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CONSENT_REQUIRED',
        'Confirm that you are the parent or legal guardian to add a child.',
        { currentVersions: { guardian: FAMILY_CONSENT_VERSIONS.guardian } },
      );
    }
    await this.family.checkLimit(accountId);
    if (person.branchId) await this.records.checkBranch(person.branchId);

    const account = await this.prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    const holderMobile = account.mobile!;
    const mobile = person.mobile === holderMobile ? undefined : person.mobile;
    const approvals: Approval[] = [];
    // An adult with a number decides alone. Anyone else is the account holder's responsibility.
    if (isChild || !mobile) approvals.push({ approver: 'you', mobile: holderMobile });
    if (mobile) approvals.push({ approver: 'number-owner', mobile });

    const id = randomUUID();
    const request: PendingRequest = { person: { ...person, mobile }, holderMobile, approvals };
    await this.redis.set(keyOf(accountId, id), JSON.stringify(request), 'EX', REQUEST_TTL_SECONDS);
    return { id, expiresInSeconds: REQUEST_TTL_SECONDS, nextApproval: approvals[0]! };
  }

  /** Sends a code to whoever has to approve next. */
  async sendCode(accountId: string, id: string, phone: PhoneInfo): Promise<void> {
    const { approvals } = parse(await this.redis.get(keyOf(accountId, id)));
    const next = approvals[0];
    if (next) await this.otp.request(next.mobile, PURPOSES[next.approver], phone);
  }

  /**
   * Records one approval, and adds the member after the last one. If adding fails, for example
   * because the hospital system is down, it can be tried again without another code.
   */
  async approve(
    accountId: string,
    id: string,
    code: string | undefined,
    info: RequestInfo,
  ): Promise<{ nextApproval: Approval | null; member: FamilyMember | null }> {
    const key = keyOf(accountId, id);
    const request = parse(await this.redis.get(key));
    const [current, ...others] = request.approvals;
    if (current) {
      if (!code) throw apiError(HttpStatus.BAD_REQUEST, 'CODE_REQUIRED', 'Enter the code.');
      await this.otp.check(current.mobile, PURPOSES[current.approver], code);
      await this.redis.set(key, JSON.stringify({ ...request, approvals: others }), 'KEEPTTL', 'XX');
    }
    if (others[0]) return { nextApproval: others[0], member: null };
    return { nextApproval: null, member: await this.finish(accountId, key, info) };
  }

  /** Takes the request out of Redis while it works, so that it cannot run twice. */
  private async finish(accountId: string, key: string, info: RequestInfo): Promise<FamilyMember> {
    const results = await this.redis.multi().ttl(key).getdel(key).exec();
    const [ttl, stored] = (results ?? []).map(([, value]) => value) as [number, string | null];
    const request = parse(stored);
    try {
      const { patient, existing } = await this.findOrCreatePatient(accountId, request);
      return await this.link(accountId, request, patient, existing, info);
    } catch (error) {
      if (ttl > 0) await this.redis.set(key, stored!, 'EX', ttl);
      throw error;
    }
  }

  private async findOrCreatePatient(
    accountId: string,
    request: PendingRequest,
  ): Promise<{ patient: HisPatient; existing: boolean }> {
    const { fullName, dateOfBirth, gender, branchId } = request.person;
    const numbers = provenNumbers(request);
    const found = new Map<string, HisPatient>();
    for (const number of numbers) {
      const matches = await this.hisPatients.findByMobileAndDateOfBirth(number, dateOfBirth);
      for (const patient of matches) found.set(patient.patientId, patient);
    }
    // The hospital may not know a number that was changed in the app.
    const profiles = await this.prisma.profile.findMany({
      where: { mobile: { in: numbers }, dateOfBirth: new Date(dateOfBirth) },
    });
    for (const { hisPatientId } of profiles) {
      const patient = await this.hisPatients.getPatient(hisPatientId);
      if (patient) found.set(hisPatientId, patient);
    }

    const [match, ...more] = [...found.values()].filter((one) =>
      isSameName(one.fullName, fullName),
    );
    if (more.length > 0) throw needsReview();
    if (match) return { patient: match, existing: true };
    // Another name with the same number and birth date is a twin if this account already has that
    // person. Otherwise it may be the same person, spelled differently.
    const others = [...found.keys()];
    const linked = await this.prisma.profileLink.count({
      where: { accountId, endedAt: null, profile: { hisPatientId: { in: others } } },
    });
    if (linked < others.length) throw needsReview();
    const patient = await this.records.create({
      fullName,
      dateOfBirth,
      sex: gender,
      mobile: numbers.at(-1)!,
      branchId,
    });
    return { patient, existing: false };
  }

  private async link(
    accountId: string,
    request: PendingRequest,
    { patientId: hisPatientId, ...patient }: HisPatient,
    existing: boolean,
    info: RequestInfo,
  ): Promise<FamilyMember> {
    const { person } = request;
    const isChild = !isAdult(person.dateOfBirth);
    const relationship = person.relationship.toUpperCase() as Relationship;
    const { member, notices } = await this.prisma.$transaction(async (tx) => {
      // One member at a time, so that two requests cannot pass the limit together.
      const [account] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "accounts"
        WHERE "id" = ${accountId}::uuid AND "status" = 'ACTIVE' FOR UPDATE`;
      if (!account) throw expired();
      await this.family.checkLimit(accountId, tx);

      const current = await tx.profile.findUnique({
        where: { hisPatientId },
        include: { links: { where: { endedAt: null }, include: { account: true } } },
      });
      if (current?.links.some((link) => link.accountId === accountId)) {
        throw apiError(
          HttpStatus.CONFLICT,
          'ALREADY_LINKED',
          'This person is already in your account.',
        );
      }
      const ownAccount = current?.links.find((link) => link.relationship === 'SELF')?.account;
      const ownMobile = ownAccount?.mobile ?? current?.mobile;
      // After turning 18, someone whose number was given once cannot be added without any number.
      const isAvoidingNumber =
        !isChild &&
        !person.mobile &&
        (await tx.profileLink.count({
          where: { profile: { hisPatientId }, memberMobile: { not: null } },
        })) > 0;
      if (isAvoidingNumber || (ownMobile && !provenNumbers(request).includes(ownMobile))) {
        throw apiError(
          HttpStatus.CONFLICT,
          'MEMBER_HAS_MOBILE',
          'This person has their own mobile number. Enter it so that they can approve.',
        );
      }

      // A child's number is often a parent's, so only an adult's is saved as their own.
      const mobile = isChild ? undefined : person.mobile;
      const profile = await tx.profile.upsert({
        where: { hisPatientId },
        create: {
          hisPatientId,
          fullName: patient.fullName,
          dateOfBirth: new Date(patient.dateOfBirth),
          gender: GENDER[patient.sex],
          mobile,
        },
        update: { mobile },
      });
      const link = await tx.profileLink.create({
        data: { accountId, profileId: profile.id, relationship },
      });
      const notices = (current?.links ?? [])
        .filter((other) => other.relationship !== 'SELF')
        .map((other) => sharedNotice(other.accountId));
      for (const notice of notices) await this.notifications.addToInbox(notice, tx);
      if (isChild || person.mobile) {
        const consent = isChild
          ? { type: 'GUARDIAN' as const, textVersion: FAMILY_CONSENT_VERSIONS.guardian }
          : { type: 'FAMILY_LINK' as const, textVersion: FAMILY_CONSENT_VERSIONS.familyLink };
        await tx.consent.create({
          data: { accountId, profileId: profile.id, relationship, ...consent },
        });
      }
      await this.audit.record(
        {
          actor: { type: 'ACCOUNT', id: accountId },
          action: 'family.added',
          profileId: profile.id,
          metadata: {
            linkedToExistingRecord: existing,
            isChild,
            approvedByNumberOwner: person.mobile !== undefined,
          },
          ...info,
        },
        tx,
      );
      const saved = await tx.profileLink.findUniqueOrThrow({
        where: { id: link.id },
        include: MEMBER,
      });
      return { member: memberView(saved), notices };
    });
    for (const notice of notices) await this.notifications.sendPush(notice);
    return member;
  }
}

/**
 * The numbers a record may be found by once nobody is left to approve: the account holder's, which
 * they signed in with, and then the one that was given.
 */
function provenNumbers({ person, holderMobile }: PendingRequest): string[] {
  return person.mobile ? [holderMobile, person.mobile] : [holderMobile];
}

/** Tells an account that another one can now see the same family member. */
const sharedNotice = (accountId: string): NewNotification => ({
  accountId,
  category: 'ACCOUNT_SECURITY',
  title: 'A family member is now shared',
  body: 'Another account can now also manage the care of one of your family members.',
  deepLink: '/family',
});

const keyOf = (accountId: string, id: string) => `family:request:${accountId}:${id}`;

function parse(stored: string | null): PendingRequest {
  if (!stored) throw expired();
  return JSON.parse(stored) as PendingRequest;
}

const expired = () =>
  apiError(
    HttpStatus.NOT_FOUND,
    'FAMILY_REQUEST_EXPIRED',
    'This was not approved within 10 minutes. Add the family member again.',
  );
