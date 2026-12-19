import {
  consentListSchema,
  dataExportSchema,
  downloadLinkSchema,
  otpRequestedSchema,
} from '@wellness/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FAMILY_KEY } from '@/features/family/familyApi';
import { profileKey } from '@/features/profile/profileQuery';
import { apiCommand, apiRequest, errorCode } from '@/lib/api';
import { API_BASE_URL } from '@/lib/config';

const CONSENTS_KEY = ['consents'];
const EXPORT_KEY = ['data-export'];
const CHECK_EVERY_MS = 5_000;

export function useConsents() {
  return useQuery({
    queryKey: CONSENTS_KEY,
    queryFn: () => apiRequest('/v1/account/consents', consentListSchema),
  });
}

/** Gives or withdraws the consent to health tips and offers. */
export function useSetPromotions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accepted: boolean) =>
      apiCommand('/v1/account/consents/promotions', { method: 'PUT', body: { accepted } }),
    // Also after an error: the answer may have been lost after the change was saved.
    onSettled: () => queryClient.invalidateQueries({ queryKey: CONSENTS_KEY }),
  });
}

/** Withdraws the consent about a family member, which removes them from the account. */
export function useWithdrawFamilyConsent(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => apiCommand(`/v1/account/consents/${id}/withdraw`, { method: 'POST' }),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: CONSENTS_KEY }),
        queryClient.invalidateQueries({ queryKey: FAMILY_KEY }),
        // If this person is active, the refusal of this request leads back to the own profile.
        queryClient.invalidateQueries({ queryKey: profileKey(undefined).slice(0, 1) }),
      ]),
  });
}

/** The current copy of the patient's data, or null. Checked again while it is being prepared. */
export function useDataExport() {
  return useQuery({
    queryKey: EXPORT_KEY,
    queryFn: async () => (await apiRequest('/v1/account/export', dataExportSchema)).export,
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.status === 'preparing' ? CHECK_EVERY_MS : false),
  });
}

export function useRequestExport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await apiRequest('/v1/account/export', dataExportSchema, { method: 'POST' })).export,
    onSuccess: (requested) => queryClient.setQueryData(EXPORT_KEY, requested),
  });
}

export function useDownloadExport(id: string) {
  const queryClient = useQueryClient();
  const path = `/v1/account/export/${id}`;

  /** Shows the current state again when the server no longer has this copy. */
  async function call<T>(request: () => Promise<T>): Promise<T> {
    try {
      return await request();
    } catch (error) {
      if (errorCode(error) === 'EXPORT_NOT_AVAILABLE') {
        void queryClient.invalidateQueries({ queryKey: EXPORT_KEY });
      }
      throw error;
    }
  }

  return {
    sendCode: async () => {
      await call(() => apiRequest(`${path}/request-code`, otpRequestedSchema, { method: 'POST' }));
    },
    /** Returns the address to download from. It works for a few minutes. */
    getLink: async (code: string) => {
      const { url } = await call(() =>
        apiRequest(`${path}/download`, downloadLinkSchema, { method: 'POST', body: { code } }),
      );
      return url.startsWith('/') ? `${API_BASE_URL}${url}` : url;
    },
  };
}
