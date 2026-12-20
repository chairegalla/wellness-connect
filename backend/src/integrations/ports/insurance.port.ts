import type { DocumentFile, IsoDate, IsoDateTime, Paise } from './common.js';

export interface Insurer {
  insurerId: string;
  name: string;
  kind: 'insurer' | 'tpa' | 'government-scheme';
  /** Branches with cashless treatment. Empty when the insurer is not empanelled with the group. */
  cashlessBranchIds: string[];
}

export interface PolicyDetails {
  /** Our own ID of the policy. It stays the same when the patient corrects the details. */
  reference: string;
  /** Whom the policy covers, who is not always its holder. */
  patientId: string;
  insurerId: string;
  policyNumber: string;
  holderName: string;
  validFrom: IsoDate;
  validTo: IsoDate;
}

export interface PolicySubmission extends PolicyDetails {
  cardFront: DocumentFile;
  cardBack: DocumentFile;
}

/** What the insurance desk recorded for a verified policy. */
export interface Coverage {
  sumInsuredPaise: Paise;
  /** What is left of the sum insured. Absent when the insurer does not say. */
  availablePaise?: Paise;
  validFrom: IsoDate;
  validTo: IsoDate;
  coPayPercent?: number;
  /** The most that is covered for a room each day. Absent when there is no limit, or not known. */
  roomRentLimitPaise?: Paise;
  updatedAt: IsoDateTime;
}

export interface PolicyVerification {
  status: 'verified' | 'pending' | 'rejected';
  /** Why it was rejected, written for the patient. */
  reason?: string;
  coverage?: Coverage;
}

export type ClaimStatus =
  'submitted' | 'query-raised' | 'approved' | 'partially-approved' | 'rejected' | 'settled';

/** A question of the insurer that has not been answered yet. */
export interface ClaimQuery {
  message: string;
  requestedDocuments: string[];
  raisedAt: IsoDateTime;
}

export interface ClaimDocument {
  documentId: string;
  documentType: string;
  uploadedAt: IsoDateTime;
}

export interface Claim {
  claimId: string;
  patientId: string;
  insurerId: string;
  policyNumber: string;
  branchId: string;
  kind: 'pre-authorization' | 'claim';
  type: 'cashless' | 'reimbursement';
  status: ClaimStatus;
  claimedPaise: Paise;
  approvedPaise?: Paise;
  /** Only there while the status is `query-raised`. */
  query?: ClaimQuery;
  /** What the patient uploaded, oldest first. */
  documents: ClaimDocument[];
  submittedAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

/** Without the question: finding out that there is one does not need it. */
export interface ClaimChange {
  claimId: string;
  patientId: string;
  /** Only there while a question waits for an answer. */
  queryRaisedAt?: IsoDateTime;
}

export interface ClaimDocumentUpload {
  /** Uploading the same one again does not attach it twice. */
  uploadId: string;
  claimId: string;
  documentType: string;
  file: DocumentFile;
}

/** Whether the insurer has not decided yet, so that documents can still be added. */
export function isOpenClaim({ status }: Pick<Claim, 'status'>): boolean {
  return status === 'submitted' || status === 'query-raised';
}

/** Insurers, policy checks and claims, through the HIS insurance desk or a TPA. */
export abstract class InsurancePort {
  abstract listInsurers(): Promise<Insurer[]>;

  /**
   * Gives a new or corrected policy to the insurance desk to verify. The same `reference` again
   * replaces what was sent before, and the policy is then pending until the desk has looked at it.
   */
  abstract submitPolicy(submission: PolicySubmission): Promise<void>;

  /** What the desk has found out so far. A policy that it does not know is pending. */
  abstract verifyPolicy(policy: PolicyDetails): Promise<PolicyVerification>;

  /** The claims and pre-authorizations of a patient, in any order. */
  abstract listClaims(patientId: string): Promise<Claim[]>;

  abstract getClaim(claimId: string): Promise<Claim | null>;

  /** The claims of all patients that changed at or after this time, in any order. */
  abstract listClaimChanges(since: IsoDateTime): Promise<ClaimChange[]>;

  /**
   * Attaches a document to a claim and tells the insurance desk about it. Throws `NOT_FOUND` for an
   * unknown claim, and `CONFLICT` for one that is no longer open.
   */
  abstract uploadClaimDocument(upload: ClaimDocumentUpload): Promise<{ documentId: string }>;
}
