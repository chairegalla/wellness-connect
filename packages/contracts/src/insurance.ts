import { z } from 'zod';
import { branchSchema } from './branches';

/*
 * The insurance policies and claims of the person in the `X-Profile-Id` header. Every account
 * linked to the person sees and changes the same ones. Dates are Indian days, and amounts are in
 * paise.
 *
 * GET   /v1/insurance/insurers                   Insurer[]
 * GET   /v1/insurance/policies                   InsurancePolicy[]
 * POST  /v1/insurance/policies                   NewPolicy as a form -> InsurancePolicy
 * GET   /v1/insurance/policies/:id               InsurancePolicy
 * PATCH /v1/insurance/policies/:id               PolicyUpdate as a form -> InsurancePolicy
 * GET   /v1/insurance/claims                     ClaimSummary[]
 * GET   /v1/insurance/claims/:claimId            Claim
 * POST  /v1/insurance/claims/:claimId/documents  NewClaimDocument as a form -> Claim
 *
 * "As a form" means multipart/form-data, with the files in fields of their own. Files are JPEG, PNG
 * or PDF, up to 10 MB each. They cannot be downloaded again.
 *
 * Errors: POLICY_NOT_FOUND (404), RECORD_NOT_FOUND (404, the claim), INSURER_NOT_FOUND (400),
 * POLICY_ID_USED (409), CLAIM_CLOSED (409, see `canUpload`), FILE_TOO_LARGE (413) and
 * FILE_TYPE_NOT_ALLOWED (415, with the field in `fields`).
 */

const isoTime = z.iso.datetime({ offset: true });

const branchNameSchema = branchSchema.pick({ branchId: true, name: true, city: true });

export const insurerSchema = z.object({
  insurerId: z.string(),
  name: z.string(),
  kind: z.enum(['insurer', 'tpa', 'government-scheme']),
  /** Empty: not empanelled with the hospital group, so there is no cashless treatment. */
  cashlessBranchIds: z.array(z.string()),
});

/** Response of GET /v1/insurance/insurers, by name. */
export const insurerListSchema = z.array(insurerSchema);

/** What the hospital's insurance desk recorded. */
export const coverageSchema = z.object({
  sumInsuredPaise: z.number(),
  /** What is left of it. Null when the insurer does not say. */
  availablePaise: z.number().nullable(),
  /** The share of a bill that the patient pays. Null when there is none, or it is not known. */
  coPayPercent: z.number().nullable(),
  /** The most that is covered for a room each day. Null when there is no limit, or not known. */
  roomRentLimitPaise: z.number().nullable(),
  updatedAt: isoTime,
});

export const insurancePolicySchema = z.object({
  id: z.string(),
  /** Null when the insurer is no longer listed. */
  insurer: insurerSchema.pick({ insurerId: true, name: true }).nullable(),
  /** The last characters of the policy number. The rest is never sent to the app. */
  policyNumberEnding: z.string(),
  holderName: z.string(),
  validFrom: z.iso.date(),
  /** The last day. */
  validTo: z.iso.date(),
  /** `expired`: ask the patient to update the policy. The new dates have to be sent with it. */
  status: z.enum(['pending', 'verified', 'rejected', 'expired']),
  /** Null unless it was rejected, and also then if the insurance desk gave no reason. */
  rejectionReason: z.string().nullable(),
  /**
   * False: the insurer is not empanelled. Say that cashless treatment is not available with it, and
   * that the patient can claim the money back.
   */
  cashlessAvailable: z.boolean(),
  /** Where cashless treatment is available. It can be at some of the branches only. */
  cashlessBranches: z.array(branchNameSchema),
  /** Null unless the policy is verified, and also then if nothing is recorded yet. */
  coverage: coverageSchema.nullable(),
});

/** Response of GET /v1/insurance/policies, newest first. */
export const insurancePolicyListSchema = z.array(insurancePolicySchema);

export const claimSummarySchema = z.object({
  claimId: z.string(),
  /** `pre-authorization`: asked before or during a cashless treatment. */
  kind: z.enum(['pre-authorization', 'claim']),
  type: z.enum(['cashless', 'reimbursement']),
  status: z.enum([
    'submitted',
    'query-raised',
    'approved',
    'partially-approved',
    'rejected',
    'settled',
  ]),
  /** Null when the insurer is no longer listed. */
  insurer: insurerSchema.pick({ insurerId: true, name: true }).nullable(),
  policyNumberEnding: z.string(),
  /** Null when the branch is no longer listed. */
  branch: branchNameSchema.nullable(),
  claimedPaise: z.number(),
  /** Null until the insurer has approved an amount. */
  approvedPaise: z.number().nullable(),
  /** Whether the patient can add documents: the insurer has not decided yet. */
  canUpload: z.boolean(),
  submittedAt: isoTime,
  updatedAt: isoTime,
});

/** Response of GET /v1/insurance/claims, the last changed first. */
export const claimListSchema = z.array(claimSummarySchema);

/** Response of GET /v1/insurance/claims/:claimId. */
export const claimSchema = claimSummarySchema.extend({
  /** The insurer's question. Null unless the status is `query-raised`. */
  query: z
    .object({
      message: z.string(),
      /** Can be empty, when the insurer only asks for an answer. */
      requestedDocuments: z.array(z.string()),
      raisedAt: isoTime,
    })
    .nullable(),
  /** What was uploaded, oldest first. */
  documents: z.array(
    z.object({ documentId: z.string(), documentType: z.string(), uploadedAt: isoTime }),
  ),
});

export type Insurer = z.infer<typeof insurerSchema>;
export type Coverage = z.infer<typeof coverageSchema>;
export type InsurancePolicy = z.infer<typeof insurancePolicySchema>;
export type ClaimSummary = z.infer<typeof claimSummarySchema>;
export type Claim = z.infer<typeof claimSchema>;

/** What the patient fills in. */
export interface PolicyFields {
  insurerId: string;
  /** 4 to 50 letters and digits, with spaces, dots, dashes and slashes in between. */
  policyNumber: string;
  /** Up to 200 characters. */
  holderName: string;
  validFrom: string;
  /** Not before `validFrom`, and not in the past. */
  validTo: string;
}

/** The form of POST /v1/insurance/policies, with the card in the files `front` and `back`. */
export interface NewPolicy extends PolicyFields {
  /** A new UUID from the phone. Sending the same one again does not add the policy twice. */
  id: string;
}

/**
 * The form of PATCH /v1/insurance/policies/:id, with the files that change. Whatever is left out
 * stays as it is. The insurance desk then verifies the policy again.
 */
export type PolicyUpdate = Partial<PolicyFields>;

/** The form of POST /v1/insurance/claims/:claimId/documents, with the document in `file`. */
export interface NewClaimDocument {
  /** A new UUID from the phone. Sending the same one again does not add the document twice. */
  id: string;
  /** One of `requestedDocuments`, or the patient's own words. Up to 100 characters. */
  documentType: string;
}
