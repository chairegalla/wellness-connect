import { z } from 'zod';

/*
 * A fresh check with the PIN or the fingerprint before sensitive actions:
 *
 * POST /v1/auth/step-up/setup    StepUpSetup -> 204. Right after signing in, within 15 minutes.
 * POST /v1/auth/step-up          StepUpProof -> StepUpToken
 *
 * Send the token in the `X-Step-Up` header, and keep it in memory only. Without one, a sensitive
 * action answers STEP_UP_REQUIRED (403): ask the patient, get a token and repeat the request. These
 * are changing the mobile number, starting to add a family member, ending someone's access or a
 * family consent, downloading the data export, opening a report with `needsUnlock`, and deleting
 * the account.
 *
 * Errors: WRONG_PIN (403, with `attemptsRemaining`; the fifth ends the session), and
 * STEP_UP_NOT_SET (409: the patient has to sign in again).
 */

export interface StepUpSetup {
  pin: string;
  /** A random secret of this phone, sent instead of the PIN after a fingerprint. */
  key: string;
}

export type StepUpProof = { pin: string } | { key: string };

export const stepUpTokenSchema = z.object({ token: z.string(), expiresInSeconds: z.number() });
