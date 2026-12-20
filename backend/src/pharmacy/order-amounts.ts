import type {
  PharmacyOrderItem,
  PharmacyOrderStatus,
  PharmacySubstitution,
  Prisma,
} from '../generated/prisma/client.js';

export const WITH_ITEMS = {
  items: {
    orderBy: { position: 'asc' },
    include: { substitutions: { orderBy: { createdAt: 'asc' } } },
  },
} satisfies Prisma.PharmacyOrderInclude;

export type OrderItem = PharmacyOrderItem & { substitutions: PharmacySubstitution[] };
export type FullOrder = Prisma.PharmacyOrderGetPayload<{ include: typeof WITH_ITEMS }>;

/** The pharmacy has it, and has not packed it yet. */
const CHANGEABLE: PharmacyOrderStatus[] = ['PLACED', 'ON_HOLD', 'VERIFIED'];
const CURRENT: PharmacySubstitution['status'][] = ['PROPOSED', 'APPROVED', 'ACCEPTED'];

export const isChangeable = (status: PharmacyOrderStatus) => CHANGEABLE.includes(status);

type Priced = Pick<PharmacyOrderItem, 'status' | 'quantity' | 'unitPricePaise'> & {
  substitutions: PharmacySubstitution[];
};
type PricedOrder = Pick<FullOrder, 'status' | 'deliveryFeePaise'> & { items: Priced[] };

/** The substitute that is proposed for an item, or has taken its place. */
export function currentSubstitution({
  substitutions,
}: Pick<Priced, 'substitutions'>): PharmacySubstitution | undefined {
  return substitutions.find(({ status }) => CURRENT.includes(status));
}

/** A substitute counts only once it is accepted: until then the price is that of the item. */
export function amountOf(item: Priced): number {
  if (item.status !== 'ACTIVE') return 0;
  const substitution = currentSubstitution(item);
  const price =
    substitution?.status === 'ACCEPTED' ? substitution.unitPricePaise : item.unitPricePaise;
  return price * item.quantity;
}

/** What a substitute costs more than the item itself. Below 0 when it is cheaper. */
export function differenceOf(
  { quantity, unitPricePaise }: Pick<Priced, 'quantity' | 'unitPricePaise'>,
  substitution: Pick<PharmacySubstitution, 'unitPricePaise'>,
): number {
  return (substitution.unitPricePaise - unitPricePaise) * quantity;
}

/** What the order costs now. Nothing once it is cancelled, or when no item is left to deliver. */
export function totalOf({ status, items, deliveryFeePaise }: PricedOrder): number {
  if (status === 'CANCELLED' || !items.some((item) => item.status === 'ACTIVE')) return 0;
  return items.reduce((sum, item) => sum + amountOf(item), deliveryFeePaise);
}

/**
 * What the patient still has to pay: all of a new order, and later on the difference for the
 * substitutes they have approved. `heldPaise` is what was paid and not refunded.
 */
export function dueOf(order: PricedOrder, heldPaise: number): number {
  const waiting = isChangeable(order.status)
    ? order.items.flatMap((item) => {
        const substitution = currentSubstitution(item);
        const isWaiting = item.status === 'ACTIVE' && substitution?.status === 'APPROVED';
        return isWaiting ? [differenceOf(item, substitution)] : [];
      })
    : [];
  if (order.status !== 'AWAITING_PAYMENT' && waiting.length === 0) return 0;
  const neededPaise = waiting.reduce((sum, paise) => sum + paise, totalOf(order));
  return Math.max(0, neededPaise - heldPaise);
}
