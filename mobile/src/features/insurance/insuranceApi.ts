import {
  claimListSchema,
  claimSchema,
  insurancePolicyListSchema,
  insurancePolicySchema,
  insurerListSchema,
  type InsurancePolicy,
  type PolicyFields,
} from '@wellness/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { profileKey, useActiveProfileQuery } from '@/features/profile/profileQuery';
import { apiRequest } from '@/lib/api';
import { appendFile, removePicked, type PickedFile } from '@/lib/pickFile';
import { useSessionStore } from '@/store/session';

const PATH = '/v1/insurance';
const POLICIES = `${PATH}/policies`;
/** A photo takes a while on a slow connection. */
const UPLOAD_TIMEOUT_MS = 90_000;
const claimPath = (id: string) => `${PATH}/claims/${encodeURIComponent(id)}`;

export const useInsurers = () =>
  useActiveProfileQuery('insurers', `${PATH}/insurers`, insurerListSchema);
export const usePolicies = () =>
  useActiveProfileQuery('policies', POLICIES, insurancePolicyListSchema);
export const useClaims = () => useActiveProfileQuery('claims', `${PATH}/claims`, claimListSchema);
export const useClaim = (id: string) =>
  useActiveProfileQuery(`claim ${id}`, claimPath(id), claimSchema);

export type Files = Partial<Record<'front' | 'back' | 'file', PickedFile | null>>;

function toForm(fields: object, files: Files): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const [name, file] of Object.entries(files)) if (file) appendFile(form, name, file);
  return form;
}

type Save = { fields: Partial<PolicyFields>; files: Files };

/** Adds a policy under the new ID, or changes the one that is given. */
export function useSavePolicy(newId: string, policy: InsurancePolicy | undefined) {
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  return useMutation({
    mutationFn: ({ fields, files }: Save) =>
      apiRequest(policy ? `${POLICIES}/${policy.id}` : POLICIES, insurancePolicySchema, {
        method: policy ? 'PATCH' : 'POST',
        form: toForm(policy ? fields : { ...fields, id: newId }, files),
        profileId,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      }),
    onSuccess: (_saved, { files }) => Object.values(files).forEach(removePicked),
    onSettled: () => queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'policies') }),
  });
}

type ClaimDocument = { id: string; documentType: string; file: PickedFile };

export function useSendClaimDocument(claimId: string) {
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  return useMutation({
    mutationFn: ({ id, documentType, file }: ClaimDocument) =>
      apiRequest(`${claimPath(claimId)}/documents`, claimSchema, {
        method: 'POST',
        form: toForm({ id, documentType }, { file }),
        profileId,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      }),
    onSuccess: (claim, { file }) => {
      removePicked(file);
      queryClient.setQueryData(profileKey(profileId, `claim ${claimId}`), claim);
    },
    onSettled: () =>
      Promise.all(
        ['claims', `claim ${claimId}`].map((name) =>
          queryClient.invalidateQueries({ queryKey: profileKey(profileId, name) }),
        ),
      ),
  });
}
