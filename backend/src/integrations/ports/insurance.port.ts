import type { IsoDate, IsoDateTime, Paise } from './common.js';

export interface Insurer {
  insurerId: string;
  name: string;
  kind: 'insurer' | 'tpa' | 'government-scheme';
  /** Branches where this insurer is empanelled for cashless treatment. */
  cashlessBranchIds: string[];
}

export interface PolicyDetails {
  insurerId: string;
  policyNumber: string;
  holderName: string;
  holderDateOfBirth: IsoDate;
}

export interface Coverage {
  sumInsuredPaise: Paise;
  availablePaise: Paise;
  validFrom: IsoDate;
  validTo: IsoDate;
  coPayPercent?: number;
}

export interface PolicyVerification {
  status: 'verified' | 'pending' | 'rejected';
  reason?: string;
  coverage?: Coverage;
}

export type ClaimStage =
  | 'pre-auth-requested'
  | 'pre-auth-approved'
  | 'pre-auth-rejected'
  | 'query-raised'
  | 'claim-submitted'
  | 'approved'
  | 'partly-approved'
  | 'rejected'
  | 'settled';

export interface Claim {
  claimId: string;
  patientId: string;
  insurerId: string;
  policyNumber: string;
  type: 'cashless' | 'reimbursement';
  stage: ClaimStage;
  claimedPaise: Paise;
  approvedPaise?: Paise;
  /** The insurer's question when the stage is `query-raised`. */
  queryMessage?: string;
  updatedAt: IsoDateTime;
}

export interface ClaimDocumentUpload {
  claimId: string;
  documentType: string;
  fileName: string;
  contentType: string;
  data: Uint8Array;
}

/** Insurers, policy checks and claims, through the HIS insurance desk or a TPA. */
export abstract class InsurancePort {
  abstract listInsurers(): Promise<Insurer[]>;

  abstract verifyPolicy(policy: PolicyDetails): Promise<PolicyVerification>;

  abstract listClaims(patientId: string): Promise<Claim[]>;

  abstract getClaim(claimId: string): Promise<Claim | null>;

  abstract uploadClaimDocument(upload: ClaimDocumentUpload): Promise<{ documentId: string }>;
}
