import { Injectable } from '@nestjs/common';
import { indianDate } from '../config/india-time.js';
import type { InsurancePolicy, Profile } from '../generated/prisma/client.js';
import type { IsoDate } from '../integrations/ports/common.js';
import {
  InsurancePort,
  type Coverage,
  type PolicyDetails,
  type PolicyVerification,
} from '../integrations/ports/insurance.port.js';
import { PolicyNumberCipher } from './policy-number-cipher.js';

export interface PolicyState {
  status: 'pending' | 'verified' | 'rejected' | 'expired';
  /** Only for a rejected policy, if the insurance desk gave a reason. */
  rejectionReason: string | null;
  /** Only for a verified policy. */
  coverage: Coverage | null;
  /** As the insurance desk recorded them, or else as the patient entered them. */
  validFrom: IsoDate;
  validTo: IsoDate;
}

/** A policy with the hospital's ID of the person it covers. */
export type PolicyWithPatient = InsurancePolicy & { profile: Pick<Profile, 'hisPatientId'> };

/** How a policy stands. The insurance desk is asked each time, and its answer is not kept. */
@Injectable()
export class PolicyStatusService {
  constructor(
    private readonly insurance: InsurancePort,
    private readonly cipher: PolicyNumberCipher,
  ) {}

  async stateOf(policy: PolicyWithPatient): Promise<PolicyState> {
    // Until the desk has the latest details, its answer would be about the earlier ones.
    const verification: PolicyVerification = policy.submittedAt
      ? await this.insurance.verifyPolicy(this.details(policy))
      : { status: 'pending' };
    const { status, reason } = verification;
    const coverage = (status === 'verified' && verification.coverage) || null;
    const validFrom = coverage?.validFrom ?? isoDay(policy.validFrom);
    const validTo = coverage?.validTo ?? isoDay(policy.validTo);
    if (validTo < indianDate(Date.now())) {
      return { status: 'expired', rejectionReason: null, coverage: null, validFrom, validTo };
    }
    const rejectionReason = (status === 'rejected' && reason) || null;
    return { status, rejectionReason, coverage, validFrom, validTo };
  }

  /** The only place where the full policy number is read. It goes to the insurance desk alone. */
  details(policy: PolicyWithPatient): PolicyDetails {
    const { id, insurerId, holderName, policyNumberEncrypted } = policy;
    return {
      reference: id,
      patientId: policy.profile.hisPatientId,
      insurerId,
      policyNumber: this.cipher.decrypt(policyNumberEncrypted, id),
      holderName,
      validFrom: isoDay(policy.validFrom),
      validTo: isoDay(policy.validTo),
    };
  }
}

export const isoDay = (date: Date) => date.toISOString().slice(0, 10);
