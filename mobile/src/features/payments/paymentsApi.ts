import {
  billDetailsSchema,
  billListSchema,
  depositListSchema,
  paymentListSchema,
  paymentSchema,
  type NewPayment,
  type Payment,
} from '@wellness/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { profileKey, useActiveProfileQuery } from '@/features/profile/profileQuery';
import { ApiError, apiRequest } from '@/lib/api';
import { useSessionStore } from '@/store/session';

const BILLS = '/v1/bills';
const PAYMENTS = '/v1/payments';
const ASK_AGAIN_MS = 3_000;
const one = (id: string) => `${PAYMENTS}/${encodeURIComponent(id)}`;

export const useBills = () => useActiveProfileQuery('bills', BILLS, billListSchema);
export const useBill = (id: string) =>
  useActiveProfileQuery(`bill ${id}`, `${BILLS}/${encodeURIComponent(id)}`, billDetailsSchema);
export const useDeposits = () =>
  useActiveProfileQuery('deposits', '/v1/deposits', depositListSchema);
export const usePayments = () => useActiveProfileQuery('payments', PAYMENTS, paymentListSchema);
export const receiptFile = (paymentId: string) => `${one(paymentId)}/receipt`;

/** Whether the answer can still change by itself within moments. */
export const isOpen = ({ status, outcome }: Payment) =>
  status === 'processing' || outcome === 'pending';

/** One payment, asked for again and again until the bank and the hospital have settled it. */
export function usePayment(id: string, isWaiting: boolean) {
  const profileId = useSessionStore((state) => state.activeProfileId);
  return useQuery({
    queryKey: profileKey(profileId, 'payment', id),
    queryFn: () => apiRequest(one(id), paymentSchema, { profileId: profileId! }),
    staleTime: 0,
    refetchInterval: ({ state }) =>
      isWaiting && state.data && isOpen(state.data) ? ASK_AGAIN_MS : false,
  });
}

/** Bills, deposits and appointments all change with a payment. */
export function useRefreshAfterPayment() {
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId);
  return () =>
    queryClient.invalidateQueries({
      predicate: ({ queryKey: [scope, id, name] }) =>
        scope === 'profile' && id === profileId && name !== 'payment',
    });
}

/** Asks for a payment and opens it, or the one for the same thing that is still in progress. */
export function useStartPayment() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const refresh = useRefreshAfterPayment();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  return useMutation({
    mutationFn: async (body: NewPayment): Promise<string> => {
      try {
        const payment = await apiRequest(PAYMENTS, paymentSchema, {
          method: 'POST',
          body,
          profileId,
        });
        queryClient.setQueryData(profileKey(profileId, 'payment', payment.paymentId), payment);
        return payment.paymentId;
      } catch (error) {
        const inProgress =
          error instanceof ApiError && error.code === 'PAYMENT_IN_PROGRESS'
            ? error.body?.paymentId
            : null;
        if (inProgress) return inProgress;
        throw error;
      }
    },
    onSuccess: (id) => router.push({ pathname: '/payment', params: { id } }),
    // What is due may have changed at the branch.
    onSettled: refresh,
  });
}

/** For when the patient closes the checkout. The bank may already be working on it. */
export function useCancelPayment(id: string) {
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  return useMutation({
    mutationFn: () => apiRequest(`${one(id)}/cancel`, paymentSchema, { method: 'POST', profileId }),
    onSuccess: (payment) => queryClient.setQueryData(profileKey(profileId, 'payment', id), payment),
  });
}
