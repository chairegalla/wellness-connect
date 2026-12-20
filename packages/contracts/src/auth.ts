import { z } from 'zod';
import { limitReachedSchema } from './appointments';
import { allergyMatchSchema } from './medications';
import { amountRefusedSchema, paymentInProgressSchema } from './payments';
import { slotSchema } from './doctors';

/** Response of POST /v1/auth/otp/request. */
export const otpRequestedSchema = z.object({ expiresInSeconds: z.number() });

/** Response of POST /v1/auth/otp/verify. */
export const otpVerifiedSchema = z.object({
  /** Proves that the mobile number was verified. Works once, to sign in or to register. */
  verificationToken: z.string(),
  expiresInSeconds: z.number(),
});

/** Response of GET /v1/auth/policies: the versions a new patient must accept. */
export const policyVersionsSchema = z.object({ terms: z.string(), privacy: z.string() });

/** Response of POST /v1/auth/refresh. */
export const sessionTokensSchema = z.object({
  accessToken: z.string(),
  accessTokenExpiresInSeconds: z.number(),
  refreshToken: z.string(),
});

/** Response of POST /v1/auth/sign-in. */
export const signedInSchema = sessionTokensSchema.extend({
  accountId: z.string(),
  profile: z.object({ id: z.string(), hisPatientId: z.string(), fullName: z.string() }),
});

/** Response of POST /v1/auth/register. */
export const registeredSchema = signedInSchema.extend({ linkedToExistingRecord: z.boolean() });

/** The body of every error the app can act on. */
export const apiErrorSchema = z.object({
  code: z.string(),
  attemptsRemaining: z.number().optional(),
  retryAfterSeconds: z.number().optional(),
  fields: z.array(z.string()).optional(),
  /** Comes with SLOT_TAKEN: the next free times at the same branch, of the same type. */
  nextSlots: z.array(slotSchema).optional(),
  // Come with BOOKING_LIMIT_REACHED and DOCTOR_DAY_LIMIT_REACHED.
  ...limitReachedSchema.partial().shape,
  // Comes with ALLERGY_MATCH.
  ...allergyMatchSchema.partial().shape,
  // Come with AMOUNT_TOO_LOW and AMOUNT_TOO_HIGH.
  ...amountRefusedSchema.partial().shape,
  // Comes with PAYMENT_IN_PROGRESS.
  ...paymentInProgressSchema.partial().shape,
});

export type PolicyVersions = z.infer<typeof policyVersionsSchema>;
export type SessionTokens = z.infer<typeof sessionTokensSchema>;
export type SignedIn = z.infer<typeof signedInSchema>;
export type Registered = z.infer<typeof registeredSchema>;
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;
