import { prescriptionImportSchema } from '@wellness/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { profileKey } from '@/features/profile/profileQuery';
import { apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';

const PATH = '/v1/medications';
export const MEDICINES = 'medicines';

/** Copies the medicines of a prescription to the list. Safe to repeat. */
export function useAddFromPrescription(prescriptionId: string) {
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  return useMutation({
    mutationFn: (confirmAllergyMatch: boolean) =>
      apiRequest(`${PATH}/from-prescription`, prescriptionImportSchema, {
        method: 'POST',
        body: { prescriptionId, confirmAllergyMatch },
        profileId,
      }),
    // Also after an error: the answer may have been lost after they were saved.
    onSettled: () => queryClient.invalidateQueries({ queryKey: profileKey(profileId, MEDICINES) }),
  });
}
