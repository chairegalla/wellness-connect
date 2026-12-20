import {
  cartQuoteSchema,
  medicineSearchResultSchema,
  pharmacyListSchema,
  pharmacyOrderListSchema,
  pharmacyOrderSchema,
  placedOrdersSchema,
  prescriptionCartSchema,
  type Cart as QuotedCart,
  type NewPharmacyOrder,
  type PharmacyOrder,
} from '@wellness/contracts';
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import { profileKey, useActiveProfileQuery } from '@/features/profile/profileQuery';
import { apiRequest, UPLOAD_TIMEOUT_MS } from '@/lib/api';
import { appendFile, removePicked, type PickedFile } from '@/lib/pickFile';
import { useSessionStore } from '@/store/session';
import { addPrescription, EMPTY_CART, useCartStore, type Cart } from './cartStore';

const PATH = '/v1/pharmacy';
const ORDERS = `${PATH}/orders`;
export const SHORTEST_SEARCH = 2;

const useProfileId = () => useSessionStore((state) => state.activeProfileId)!;

const branchesQuery = (profileId: string) =>
  queryOptions({
    queryKey: profileKey(profileId, 'pharmacies'),
    queryFn: () => apiRequest(`${PATH}/branches`, pharmacyListSchema, { profileId }),
  });

/** The pharmacies, and the one to order from: the first, until the patient chooses another. */
export function usePharmacies() {
  const query = useQuery(branchesQuery(useProfileId()));
  const { branchId } = useCart().cart;
  const chosen = query.data?.find((pharmacy) => pharmacy.branchId === branchId) ?? query.data?.[0];
  return { query, chosen };
}

export function useCart() {
  const profileId = useProfileId();
  const cart = useCartStore(({ carts }) => carts[profileId]) ?? EMPTY_CART;
  const { change } = useCartStore.getState();
  return { cart, change: (by: (cart: Cart) => Partial<Cart>) => change(profileId, by) };
}

export function useMedicineSearch(branchId: string | undefined, text: string) {
  const profileId = useProfileId();
  return useQuery({
    queryKey: profileKey(profileId, 'medicine search', branchId ?? '', text),
    queryFn: () =>
      apiRequest(`${PATH}/medicines/search`, medicineSearchResultSchema, {
        method: 'POST',
        body: { branchId, text },
        profileId,
      }),
    enabled: Boolean(branchId) && text.length >= SHORTEST_SEARCH,
  });
}

/** Null: there is nothing to price yet. */
export function useQuote(cart: QuotedCart | null) {
  const profileId = useProfileId();
  return useQuery({
    queryKey: profileKey(profileId, 'quote', JSON.stringify(cart)),
    queryFn: () =>
      apiRequest(`${PATH}/quote`, cartQuoteSchema, { method: 'POST', body: cart, profileId }),
    enabled: cart !== null,
    // The total does not disappear while another pack is added.
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

/** Puts the medicines of a hospital prescription in the cart. */
export function useOrderPrescription(prescriptionId: string) {
  const profileId = useProfileId();
  const queryClient = useQueryClient();
  const { cart, change } = useCart();
  return useMutation({
    mutationFn: async () => {
      const pharmacies = await queryClient.ensureQueryData(branchesQuery(profileId));
      const branchId = cart.branchId ?? pharmacies[0]?.branchId ?? '';
      const path = `${PATH}/prescriptions/${encodeURIComponent(prescriptionId)}/cart`;
      return apiRequest(
        `${path}?branchId=${encodeURIComponent(branchId)}`,
        prescriptionCartSchema,
        { profileId },
      );
    },
    onSuccess: (found) => change((current) => addPrescription(current, prescriptionId, found)),
  });
}

/** Sends a photo or PDF of a prescription. It is deleted after a day if no order uses it. */
export function useUploadPrescription() {
  const profileId = useProfileId();
  const { change } = useCart();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: PickedFile }) => {
      const form = new FormData();
      form.append('id', id);
      appendFile(form, 'file', file);
      return apiRequest(`${PATH}/prescription-uploads`, z.object({ id: z.string() }), {
        method: 'POST',
        form,
        profileId,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      });
    },
    onSuccess: ({ id }, { file }) => {
      removePicked(file);
      change(({ uploadIds }) => ({ uploadIds: [...new Set([...uploadIds, id])] }));
    },
  });
}

export const useOrders = () =>
  useActiveProfileQuery('pharmacy orders', ORDERS, pharmacyOrderListSchema);
export const useOrder = (id: string) =>
  useActiveProfileQuery(
    `pharmacy order ${id}`,
    `${ORDERS}/${encodeURIComponent(id)}`,
    pharmacyOrderSchema,
  );

export function usePlaceOrder() {
  const profileId = useProfileId();
  const queryClient = useQueryClient();
  const { change } = useCart();
  return useMutation({
    mutationFn: (body: NewPharmacyOrder) =>
      apiRequest(ORDERS, placedOrdersSchema, { method: 'POST', body, profileId }),
    // The next cart starts at the same pharmacy.
    onSuccess: () => change(({ branchId }) => ({ ...EMPTY_CART, branchId })),
    onSettled: () =>
      Promise.all(
        // What was refused may have changed at the pharmacy.
        ['pharmacy orders', 'quote'].map((name) =>
          queryClient.invalidateQueries({ queryKey: profileKey(profileId, name) }),
        ),
      ),
  });
}

type Change = { action: 'cancel' | 'resume' } | { substitutionId: string; approve: boolean };

/** Cancels an order, goes on without what was rejected, or answers a substitute. */
export function useChangeOrder(orderId: string) {
  const profileId = useProfileId();
  const queryClient = useQueryClient();
  const key = profileKey(profileId, `pharmacy order ${orderId}`);
  return useMutation({
    mutationFn: (change: Change): Promise<PharmacyOrder> =>
      'action' in change
        ? apiRequest(`${ORDERS}/${orderId}/${change.action}`, pharmacyOrderSchema, {
            method: 'POST',
            profileId,
          })
        : apiRequest(
            `${ORDERS}/${orderId}/substitutes/${change.substitutionId}`,
            pharmacyOrderSchema,
            { method: 'POST', body: { approve: change.approve }, profileId },
          ),
    onSuccess: (order) => queryClient.setQueryData(key, order),
    onSettled: () =>
      Promise.all(
        [key, profileKey(profileId, 'pharmacy orders')].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
}
