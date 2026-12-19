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

export type Family = z.infer<typeof familySchema>;
export type FamilyMember = z.infer<typeof familyMemberSchema>;
export type FamilyApproval = z.infer<typeof approvalSchema>;
