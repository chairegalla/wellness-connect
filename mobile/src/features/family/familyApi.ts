import {
  accountAccessSchema,
  adultConsentSentSchema,
  familyApprovalSchema,
  familyRequestSchema,
  familySchema,
  otpRequestedSchema,
  type FamilyApproval,
  type FamilyMember,
} from '@wellness/contracts';
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { profileKey } from '@/features/profile/profileQuery';
import { ApiError, apiCommand, apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';

export const FAMILY_KEY = ['family'];
const ACCESS_KEY = ['account-access'];
const REQUESTS = '/v1/family/requests';

export const familyQuery = queryOptions({
  queryKey: FAMILY_KEY,
  queryFn: () => apiRequest('/v1/family', familySchema),
  // A member may have left since the last look, and then may not be offered any more.
  staleTime: 0,
});

/** The family members of the signed-in account, whichever profile is active. */
export function useFamily() {
  return useQuery(familyQuery);
}

/** Makes a person active that a message or a reminder is about. Throws if that has ended. */
export async function switchProfile(queryClient: QueryClient, profileId: string): Promise<void> {
  const { session, activeProfileId, setActiveMember } = useSessionStore.getState();
  if (profileId === activeProfileId) return;
  if (profileId === session?.profileId) return setActiveMember(null);
  const { members } = await queryClient.fetchQuery(familyQuery);
  const member = members.find(({ id }) => id === profileId);
  if (!member) throw new ApiError('Not a family member', 404, { code: 'MEMBER_NOT_FOUND' });
  setActiveMember(member);
}

export type NewMember = {
  fullName: string;
  /** An ISO date. */
  dateOfBirth: string;
  gender: FamilyMember['gender'];
  relationship: FamilyMember['relationship'];
  mobile?: string;
  branchId?: string;
  guardianConsentVersion?: string;
};

export type PendingMember = { requestId: string; approval: FamilyApproval };

async function sendCode(requestId: string): Promise<void> {
  await apiRequest(`${REQUESTS}/${requestId}/send-code`, otpRequestedSchema, { method: 'POST' });
}

/** Adding someone takes one or two codes. See "Family members" in docs/auth.md. */
export function useAddMember() {
  const queryClient = useQueryClient();
  return {
    /** Sends the details, and a code to whoever has to approve first. */
    start: async (person: NewMember): Promise<PendingMember> => {
      const { id, nextApproval } = await apiRequest(REQUESTS, familyRequestSchema, {
        method: 'POST',
        body: person,
      });
      await sendCode(id);
      return { requestId: id, approval: nextApproval };
    },
    sendCode,
    /** Returns who has to approve next, or null once the member was added. */
    approve: async (requestId: string, code?: string): Promise<FamilyApproval | null> => {
      try {
        const { nextApproval } = await apiRequest(
          `${REQUESTS}/${requestId}/approve`,
          familyApprovalSchema,
          { method: 'POST', body: { code } },
        );
        return nextApproval;
      } finally {
        // Also after an error: the answer may have been lost after the member was added.
        void queryClient.invalidateQueries({ queryKey: FAMILY_KEY });
      }
    },
  };
}

export function useRemoveMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (profileId: string) => apiCommand(`/v1/family/${profileId}`, { method: 'DELETE' }),
    onSuccess: (_result, profileId) => {
      const { activeMember, setActiveMember } = useSessionStore.getState();
      if (activeMember?.id === profileId) setActiveMember(null);
      queryClient.removeQueries({ queryKey: profileKey(profileId) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: FAMILY_KEY }),
  });
}

/** For a member who turned 18 and has to agree to the access. */
export function useAdultConsent(profileId: string) {
  const queryClient = useQueryClient();
  const path = `/v1/family/${profileId}/adult-consent`;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: FAMILY_KEY });
  return {
    /** Returns the number the code went to: one that the member has confirmed before is kept. */
    sendCode: async (mobile: string): Promise<string> => {
      const sent = await apiRequest(`${path}/send-code`, adultConsentSentSchema, {
        method: 'POST',
        body: { mobile },
      });
      // There is a deadline now.
      refresh();
      return sent.mobile;
    },
    approve: async (code: string): Promise<void> => {
      try {
        await apiCommand(path, { method: 'POST', body: { code } });
        // The profile has the member's number now.
        void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
      } finally {
        // Also after an error: the answer may have been lost after the consent was saved.
        refresh();
      }
    },
  };
}

/** The other accounts that can see the patient's own data. */
export function useAccountAccess() {
  return useQuery({
    queryKey: ACCESS_KEY,
    queryFn: () => apiRequest('/v1/family/access', accountAccessSchema),
    staleTime: 0,
  });
}

export function useRevokeAccess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiCommand(`/v1/family/access/${id}`, { method: 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ACCESS_KEY }),
  });
}
