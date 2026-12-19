import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { isUniqueViolation } from '../database/errors.js';
import { PrismaService } from '../database/prisma.service.js';
import { isSameName } from '../family/names.js';
import type { ConsentType, Prisma, Profile } from '../generated/prisma/client.js';
import {
  HisPatientPort,
  type HisPatient,
  type Sex,
} from '../integrations/ports/his-patient.port.js';
import { GENDER, HospitalRecordService, needsReview } from './hospital-record.service.js';
import { OtpService } from './otp.service.js';
import type { RequestInfo } from './request-info.js';
import { SessionService, type Device, type SessionTokens } from './session.service.js';

/** The versions in force. Raise one when its text changes; new patients must accept the latest. */
export const POLICY_VERSIONS = { terms: '1.0', privacy: '1.0' } as const;

export interface Registration {
  verificationToken: string;
  fullName: string;
  /** An ISO date. */
  dateOfBirth: string;
  gender: Sex;
  /** Where to register a patient who has no hospital record yet. The main branch if not given. */
  branchId?: string;
  acceptedTermsVersion?: string;
  acceptedPrivacyVersion?: string;
  acceptsPromotions: boolean;
  device: Device;
}

export interface SignInResult extends SessionTokens {
  accountId: string;
  profile: { id: string; hisPatientId: string; fullName: string };
}

/** Creates accounts and signs patients in, once their mobile number has been verified by OTP. */
@Injectable()
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly hisPatients: HisPatientPort,
    private readonly records: HospitalRecordService,
  ) {}

  async signIn(
    verificationToken: string,
    device: Device,
    info: RequestInfo,
  ): Promise<SignInResult> {
    return this.otp.useVerification(verificationToken, async ({ mobile }) => {
      const account = await this.prisma.account.findFirst({
        where: { mobile, status: 'ACTIVE' },
        include: {
          profileLinks: {
            where: { relationship: 'SELF', endedAt: null },
            include: { profile: true },
          },
        },
      });
      const profile = account?.profileLinks[0]?.profile;
      if (!account || !profile) {
        throw apiError(
          HttpStatus.NOT_FOUND,
          'ACCOUNT_NOT_FOUND',
          'There is no account for this number yet. Create one to continue.',
        );
      }
      const tokens = await this.prisma.$transaction((tx) =>
        this.sessions.start(tx, account.id, device, info),
      );
      return result(account.id, profile, tokens);
    });
  }

  async register(
    input: Registration,
    info: RequestInfo,
  ): Promise<SignInResult & { linkedToExistingRecord: boolean }> {
    if (
      input.acceptedTermsVersion !== POLICY_VERSIONS.terms ||
      input.acceptedPrivacyVersion !== POLICY_VERSIONS.privacy
    ) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'CONSENT_REQUIRED',
        'Accept the current terms of use and privacy policy to create an account.',
        { currentVersions: POLICY_VERSIONS },
      );
    }

    return this.otp.useVerification(input.verificationToken, async ({ mobile }) => {
      if (await this.hasAccount(mobile)) throw accountExists();
      const { patient, existing } = await this.findOrCreatePatient(mobile, input);
      try {
        const saved = await this.prisma.$transaction((tx) =>
          this.saveAccount(tx, mobile, patient, existing, input, info),
        );
        return { ...saved, linkedToExistingRecord: existing };
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // Either the same number registered a moment ago, or another account owns this record.
        throw (await this.hasAccount(mobile)) ? accountExists() : needsReview();
      }
    });
  }

  private async hasAccount(mobile: string): Promise<boolean> {
    return (await this.prisma.account.count({ where: { mobile, status: 'ACTIVE' } })) > 0;
  }

  /**
   * If saving the account fails later, a retry finds the patient created here, so it does not
   * create a second one.
   */
  private async findOrCreatePatient(
    mobile: string,
    { fullName, dateOfBirth, gender, branchId }: Registration,
  ): Promise<{ patient: HisPatient; existing: boolean }> {
    const found = new Map<string, HisPatient>();
    for (const match of await this.hisPatients.findByMobileAndDateOfBirth(mobile, dateOfBirth)) {
      found.set(match.patientId, match);
    }
    for (const hisPatientId of await this.knownPatients(mobile, dateOfBirth, fullName)) {
      const match = await this.hisPatients.getPatient(hisPatientId);
      if (match) found.set(hisPatientId, match);
    }
    const [match, ...more] = found.values();
    if (more.length > 0) throw needsReview();
    if (match) return { patient: match, existing: true };
    const patient = await this.records.create({
      fullName,
      dateOfBirth,
      sex: gender,
      mobile,
      branchId,
    });
    return { patient, existing: false };
  }

  /**
   * Patients the app knows under this number while the hospital may still have another one, such as
   * a parent's. A number that only an account holder gave also needs a fitting name.
   */
  private async knownPatients(
    mobile: string,
    dateOfBirth: string,
    fullName: string,
  ): Promise<string[]> {
    const profiles = await this.prisma.profile.findMany({
      where: {
        dateOfBirth: new Date(dateOfBirth),
        OR: [{ mobile }, { links: { some: { memberMobile: mobile } } }],
      },
    });
    return profiles
      .filter((profile) => profile.mobile === mobile || isSameName(profile.fullName, fullName))
      .map(({ hisPatientId }) => hisPatientId);
  }

  private async saveAccount(
    tx: Prisma.TransactionClient,
    mobile: string,
    patient: HisPatient,
    existing: boolean,
    input: Registration,
    info: RequestInfo,
  ): Promise<SignInResult> {
    const details = {
      fullName: patient.fullName,
      dateOfBirth: new Date(patient.dateOfBirth),
      gender: GENDER[patient.sex],
      mobile,
    };
    // The profile is already there when another account has this person as a family member.
    const profile = await tx.profile.upsert({
      where: { hisPatientId: patient.patientId },
      create: { hisPatientId: patient.patientId, ...details },
      update: details,
    });

    const consents: { type: ConsentType; textVersion: string }[] = [
      { type: 'TERMS_OF_USE', textVersion: POLICY_VERSIONS.terms },
      { type: 'PRIVACY_POLICY', textVersion: POLICY_VERSIONS.privacy },
    ];
    if (input.acceptsPromotions) {
      consents.push({ type: 'PROMOTIONS', textVersion: POLICY_VERSIONS.privacy });
    }
    const account = await tx.account.create({
      data: {
        mobile,
        consents: { create: consents },
        profileLinks: { create: { profileId: profile.id, relationship: 'SELF' } },
      },
    });
    await this.audit.record(
      {
        actor: { type: 'ACCOUNT', id: account.id },
        action: 'account.registered',
        profileId: profile.id,
        entity: { type: 'account', id: account.id },
        metadata: {
          linkedToExistingRecord: existing,
          termsVersion: POLICY_VERSIONS.terms,
          privacyVersion: POLICY_VERSIONS.privacy,
          acceptsPromotions: input.acceptsPromotions,
        },
        ...info,
      },
      tx,
    );
    const tokens = await this.sessions.start(tx, account.id, input.device, info);
    return result(account.id, profile, tokens);
  }
}

function result(accountId: string, profile: Profile, tokens: SessionTokens): SignInResult {
  const { id, hisPatientId, fullName } = profile;
  return { ...tokens, accountId, profile: { id, hisPatientId, fullName } };
}

const accountExists = () =>
  apiError(
    HttpStatus.CONFLICT,
    'ACCOUNT_EXISTS',
    'This number already has an account. Sign in instead.',
  );
