import {
  branchListSchema,
  otpRequestedSchema,
  otpVerifiedSchema,
  policyVersionsSchema,
  registeredSchema,
  signedInSchema,
  type PolicyVersions,
} from '@wellness/contracts';
import { useQuery } from '@tanstack/react-query';
import { apiCommand, errorCode, publicRequest } from '@/lib/api';
import { getDevice } from '@/lib/device';
import { useSessionStore, type EndReason } from '@/store/session';
import { useRegistrationStore, type Details } from './registration';
import { parseDate } from './validation';

// New and returning patients start the same way, so every code is asked for as a sign-in. The
// server accepts the verified number for registering too.
const PURPOSE = 'sign-in';
const SIGN_OUT_TIMEOUT_MS = 5_000;

export async function requestCode(mobile: string): Promise<void> {
  await publicRequest('/v1/auth/otp/request', otpRequestedSchema, {
    method: 'POST',
    body: { mobile, purpose: PURPOSE },
  });
}

/** Returns the proof that the number was verified. */
export async function verifyCode(mobile: string, code: string): Promise<string> {
  const { verificationToken } = await publicRequest('/v1/auth/otp/verify', otpVerifiedSchema, {
    method: 'POST',
    body: { mobile, purpose: PURPOSE, code },
  });
  return verificationToken;
}

/** Signs in with a verified number. Returns false if the number has no account yet. */
export async function signIn(verificationToken: string): Promise<boolean> {
  try {
    const signedIn = await publicRequest('/v1/auth/sign-in', signedInSchema, {
      method: 'POST',
      body: { verificationToken, device: await getDevice() },
    });
    await useSessionStore.getState().start(signedIn);
  } catch (error) {
    if (errorCode(error) === 'ACCOUNT_NOT_FOUND') return false;
    throw error;
  }
  useRegistrationStore.getState().clear();
  return true;
}

export type Acceptance = { versions: PolicyVersions; acceptsPromotions: boolean };

/** Creates the account and signs in. */
export async function register(
  verificationToken: string,
  details: Details,
  { versions, acceptsPromotions }: Acceptance,
): Promise<void> {
  try {
    const { linkedToExistingRecord, ...signedIn } = await publicRequest(
      '/v1/auth/register',
      registeredSchema,
      {
        method: 'POST',
        body: {
          verificationToken,
          fullName: details.fullName.trim(),
          dateOfBirth: parseDate(details.dateOfBirth),
          gender: details.gender,
          branchId: details.branchId,
          acceptedTermsVersion: versions.terms,
          acceptedPrivacyVersion: versions.privacy,
          acceptsPromotions,
          device: await getDevice(),
        },
      },
    );
    await useSessionStore
      .getState()
      .start(signedIn, linkedToExistingRecord ? signedIn.profile : undefined);
  } catch (error) {
    // The number is verified, so if it got an account in the meantime this patient can use it.
    if (errorCode(error) === 'ACCOUNT_EXISTS' && (await signIn(verificationToken))) return;
    throw error;
  }
  useRegistrationStore.getState().clear();
}

/** Signs out on the server if it can be reached, and always removes the session from the phone. */
export async function signOut(reason?: EndReason): Promise<void> {
  try {
    await apiCommand('/v1/auth/sign-out', { method: 'POST', timeoutMs: SIGN_OUT_TIMEOUT_MS });
  } catch {
    // Without its tokens this phone can no longer use the session.
  }
  await useSessionStore.getState().end(reason);
}

export function usePolicyVersions() {
  return useQuery({
    queryKey: ['policy-versions'],
    queryFn: () => publicRequest('/v1/auth/policies', policyVersionsSchema),
  });
}

export function useBranches() {
  return useQuery({
    queryKey: ['branches'],
    queryFn: () => publicRequest('/v1/branches', branchListSchema),
  });
}
