import { HttpStatus, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../config/api-error.js';
import { requireEnv } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma, type ConsentType, type Profile } from '../generated/prisma/client.js';
import { PortError } from '../integrations/ports/common.js';
import {
  HisPatientPort,
  type HisPatient,
  type Sex,
} from '../integrations/ports/his-patient.port.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import { OtpService } from './otp.service.js';
import {
  SessionService,
  type Device,
  type RequestInfo,
  type SessionTokens,
} from './session.service.js';

/** The versions in force. Raise one when its text changes; new patients must accept the latest. */
export const POLICY_VERSIONS = { terms: '1.0', privacy: '1.0' } as const;

const GENDER = { female: 'FEMALE', male: 'MALE', other: 'OTHER' } as const;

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
  private readonly mainBranchId = requireEnv('MAIN_BRANCH_ID');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly hisPatients: HisPatientPort,
    private readonly scheduling: SchedulingPort,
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
    { fullName, dateOfBirth, gender, branchId = this.mainBranchId }: Registration,
  ): Promise<{ patient: HisPatient; existing: boolean }> {
    try {
      const matches = await this.hisPatients.findByMobileAndDateOfBirth(mobile, dateOfBirth);
      // Linking the wrong one would show someone else's records, so the hospital has to decide.
      if (matches.length > 1) throw needsReview();
      if (matches[0]) return { patient: matches[0], existing: true };
      const branches = await this.scheduling.listBranches();
      if (!branches.some((branch) => branch.branchId === branchId)) {
        throw apiError(
          HttpStatus.BAD_REQUEST,
          'BRANCH_NOT_FOUND',
          'Choose a branch from the list.',
        );
      }
      const patient = await this.hisPatients.createPatient({
        fullName,
        dateOfBirth,
        sex: gender,
        mobile,
        branchId,
      });
      return { patient, existing: false };
    } catch (error) {
      if (!(error instanceof PortError)) throw error;
      throw apiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'HOSPITAL_UNAVAILABLE',
        'The hospital system is not available right now. Try again in a few minutes.',
      );
    }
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

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const accountExists = () =>
  apiError(
    HttpStatus.CONFLICT,
    'ACCOUNT_EXISTS',
    'This number already has an account. Sign in instead.',
  );

const needsReview = () =>
  apiError(
    HttpStatus.CONFLICT,
    'RECORD_NEEDS_REVIEW',
    'We could not match you to one hospital record. Contact the hospital to finish registration.',
  );
