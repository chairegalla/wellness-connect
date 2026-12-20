import { videoVisitSchema } from '@wellness/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { profileKey } from '@/features/profile/profileQuery';
import { apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';

export const VIDEO_VISIT = 'video visit';
/** Often enough to see in time that joining is possible, or that the doctor did not come. */
const ASK_AGAIN_MS = 30_000;
const one = (id: string) => `/v1/video-visits/${encodeURIComponent(id)}`;

/** The state of a video consultation, by the ID of its appointment. */
export function useVideoVisit(id: string, isEnabled = true) {
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  return useQuery({
    queryKey: profileKey(profileId, VIDEO_VISIT, id),
    queryFn: () => apiRequest(one(id), videoVisitSchema, { profileId }),
    enabled: isEnabled,
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.state === 'over' ? false : ASK_AGAIN_MS),
  });
}

export function useGiveConsent(id: string) {
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const queryClient = useQueryClient();
  const queryKey = profileKey(profileId, VIDEO_VISIT, id);
  return useMutation({
    mutationFn: (textVersion: string) =>
      apiRequest(`${one(id)}/consent`, videoVisitSchema, {
        method: 'POST',
        body: { textVersion },
        profileId,
      }),
    onSuccess: (visit) => queryClient.setQueryData(queryKey, visit),
    // A refusal means that the visit or the text has changed.
    onError: () => queryClient.invalidateQueries({ queryKey }),
  });
}
