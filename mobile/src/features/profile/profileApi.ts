import {
  deletionSummarySchema,
  otpRequestedSchema,
  profileSchema,
  type Profile,
  type ProfileUpdate,
} from '@wellness/contracts';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { profileKey, useActiveProfileQuery, useProfileQuery } from './profileQuery';
import { apiCommand, apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';

const PROFILE = ['details', '/v1/profile', profileSchema] as const;

/** The profile whose data every screen shows: the patient's own, or a family member's. */
export function useActiveProfile() {
  return useActiveProfileQuery(...PROFILE);
}

/** The account holder's own profile, whichever family member is active. */
export function useOwnProfile() {
  return useProfileQuery(
    useSessionStore((state) => state.session?.profileId),
    ...PROFILE,
  );
}

export const ownProfileQuery = (profileId: string) =>
  queryOptions({
    queryKey: profileKey(profileId, PROFILE[0]),
    queryFn: () => apiRequest(PROFILE[1], PROFILE[2], { profileId }),
  });

export function useUpdateProfile(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (update: ProfileUpdate) =>
      apiRequest('/v1/profile', profileSchema, { method: 'PATCH', body: update, profileId }),
    // Nothing is kept if the patient signed out, and so emptied the cache, in the meantime.
    onSuccess: (saved) =>
      queryClient.setQueryData<Profile>(
        profileKey(profileId, 'details'),
        (current) => current && saved,
      ),
  });
}

export async function requestMobileChange(mobile: string): Promise<void> {
  await apiRequest('/v1/account/mobile/request-code', otpRequestedSchema, {
    method: 'POST',
    body: { mobile },
  });
}

export function useChangeMobile() {
  const queryClient = useQueryClient();
  const queryKey = profileKey(useSessionStore((state) => state.session?.profileId));
  return async (mobile: string, code: string) => {
    try {
      await apiCommand('/v1/account/mobile', { method: 'POST', body: { mobile, code } });
    } finally {
      // Also after an error: the answer may have been lost after the number was changed.
      void queryClient.invalidateQueries({ queryKey });
    }
  };
}

export function useDeletionSummary() {
  return useQuery({
    queryKey: ['account-deletion'],
    queryFn: () => apiRequest('/v1/account/deletion', deletionSummarySchema),
    // The patient decides on this, so it must not be an older answer.
    staleTime: 0,
    gcTime: 0,
  });
}

/** Closes the account. The server signs out every phone, so this one only forgets its session. */
export async function deleteAccount(): Promise<void> {
  await apiCommand('/v1/account/deletion', { method: 'POST' });
  await useSessionStore.getState().end('deleted');
}
