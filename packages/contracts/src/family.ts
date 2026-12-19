import { z } from 'zod';

export const RELATIONSHIPS = ['spouse', 'child', 'parent', 'sibling', 'other'] as const;

const familyMemberSchema = z.object({
  id: z.string(),
  hisPatientId: z.string(),
  fullName: z.string(),
  dateOfBirth: z.iso.date(),
  gender: z.enum(['female', 'male', 'other']),
  relationship: z.enum(RELATIONSHIPS),
  linkedAt: z.string(),
  /** Whether another account manages this person too. */
  isShared: z.boolean(),
  /** Set while someone who was added as a child, and is 18 now, has not agreed themselves. */
  adultConsent: z
    .object({
      /** When the access ends. Null while the app knows no number to ask them. */
      dueAt: z.string().nullable(),
      /** Where the code goes. Null if the account holder has to enter the number. */
      mobile: z.string().nullable(),
    })
    .nullable(),
});
const approvalSchema = z.object({
  /** Who enters the code: the account holder, or whoever owns the number that was given. */
  approver: z.enum(['you', 'number-owner']),
  mobile: z.string(),
});

/** Response of GET /v1/family. */
export const familySchema = z.object({
  members: z.array(familyMemberSchema),
  limit: z.number(),
  guardianConsentVersion: z.string(),
});

/** Response of POST /v1/family/requests. No code is sent yet: ask for it with `send-code`. */
export const familyRequestSchema = z.object({
  id: z.string(),
  expiresInSeconds: z.number(),
  nextApproval: approvalSchema,
});

/** Response of POST /v1/family/requests/:id/approve: the next approval, or the new member. */
export const familyApprovalSchema = z.object({
  nextApproval: approvalSchema.nullable(),
  member: familyMemberSchema.nullable(),
});

/** Response of POST /v1/family/:profileId/adult-consent/send-code. */
export const adultConsentSentSchema = z.object({
  mobile: z.string(),
  expiresInSeconds: z.number(),
  dueAt: z.string(),
});

/** Response of GET /v1/family/access: the other accounts that can see the patient's data. */
export const accountAccessSchema = z.array(
  z.object({
    id: z.string(),
    holderName: z.string(),
    /** What the patient is to them: `child` means that the patient is their child. */
    relationship: z.enum(RELATIONSHIPS),
    since: z.string(),
  }),
);

export type AccountAccess = z.infer<typeof accountAccessSchema>[number];
export type Family = z.infer<typeof familySchema>;
export type FamilyMember = z.infer<typeof familyMemberSchema>;
export type FamilyApproval = z.infer<typeof approvalSchema>;
