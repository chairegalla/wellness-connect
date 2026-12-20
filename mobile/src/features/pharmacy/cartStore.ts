import type { Medicine, PrescriptionCart } from '@wellness/contracts';
import { create } from 'zustand';
import { useSessionStore } from '@/store/session';

/** The API takes 1 to 99 packs of up to 50 medicines. */
export const MAX_PACKS = 99;
const MAX_MEDICINES = 50;
/** Of hospital prescriptions, and of uploaded ones. */
export const MAX_PRESCRIPTIONS = 5;

export type CartItem = { medicine: Medicine; quantity: number };
export type Cart = {
  /** Null until the patient chooses another pharmacy than the first. */
  branchId: string | null;
  items: CartItem[];
  prescriptionIds: string[];
  uploadIds: string[];
  /** What a prescription could not put in the cart, and what needs a look. */
  leftOut: PrescriptionCart['leftOut'];
  toCheck: string[];
};

export const EMPTY_CART: Cart = {
  branchId: null,
  items: [],
  prescriptionIds: [],
  uploadIds: [],
  leftOut: [],
  toCheck: [],
};

type CartStore = {
  /** By profile. Only in memory, because medicines say something about a person's health. */
  carts: Record<string, Cart>;
  change: (profileId: string, change: (cart: Cart) => Partial<Cart>) => void;
};

export const useCartStore = create<CartStore>()((set) => ({
  carts: {},
  change: (profileId, change) =>
    set(({ carts }) => {
      const cart = carts[profileId] ?? EMPTY_CART;
      return { carts: { ...carts, [profileId]: { ...cart, ...change(cart) } } };
    }),
}));

/** With 0 packs, it is taken out. */
export function setQuantity(cart: Cart, medicine: Medicine, quantity: number): Partial<Cart> {
  const { medicineId } = medicine;
  const isNew = !cart.items.some((item) => item.medicine.medicineId === medicineId);
  const packs = Math.min(quantity, MAX_PACKS);
  const toCheck = cart.toCheck.filter((id) => id !== medicineId);
  if (isNew) {
    if (cart.items.length >= MAX_MEDICINES || packs < 1) return {};
    return { items: [...cart.items, { medicine, quantity: packs }], toCheck };
  }
  const items = cart.items.flatMap((item) => {
    if (item.medicine.medicineId !== medicineId) return [item];
    return packs < 1 ? [] : [{ medicine, quantity: packs }];
  });
  return { items, toCheck };
}

/** Medicines that are in the cart already keep the number of packs that the patient chose. */
export function addPrescription(
  cart: Cart,
  prescriptionId: string,
  { items, leftOut }: PrescriptionCart,
): Partial<Cart> {
  const known = new Set(cart.items.map(({ medicine }) => medicine.medicineId));
  const added = items.filter(({ medicine }) => !known.has(medicine.medicineId));
  return {
    items: [
      ...cart.items,
      ...added.map(({ medicine, quantity }) => ({ medicine, quantity })),
    ].slice(0, MAX_MEDICINES),
    prescriptionIds: [...new Set([...cart.prescriptionIds, prescriptionId])].slice(
      -MAX_PRESCRIPTIONS,
    ),
    leftOut,
    toCheck: added.filter((item) => !item.isCalculated).map(({ medicine }) => medicine.medicineId),
  };
}

useSessionStore.subscribe((state, previous) => {
  if (previous.status === 'signedIn' && state.status !== 'signedIn') {
    useCartStore.setState({ carts: {} });
  }
});
