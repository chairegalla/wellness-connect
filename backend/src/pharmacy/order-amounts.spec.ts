import { describe, expect, it } from 'vitest';
import type { PharmacySubstitution } from '../generated/prisma/client.js';
import { dueOf, totalOf } from './order-amounts.js';

type Status = PharmacySubstitution['status'];

function item(unitPricePaise: number, quantity = 1, substitute?: [number, Status]) {
  const substitutions = substitute
    ? [{ unitPricePaise: substitute[0], status: substitute[1] } as PharmacySubstitution]
    : [];
  return { status: 'ACTIVE' as 'ACTIVE' | 'REJECTED', unitPricePaise, quantity, substitutions };
}
const order = (...items: ReturnType<typeof item>[]) => ({
  status: 'PLACED' as const,
  deliveryFeePaise: 4_000,
  items,
});

describe('the amounts of an order', () => {
  it('adds up the packs and the delivery fee', () => {
    expect(totalOf(order(item(1_000, 3), item(500)))).toBe(7_500);
  });

  it('counts a substitute only once it is accepted', () => {
    expect(totalOf(order(item(1_000, 2, [1_500, 'PROPOSED'])))).toBe(6_000);
    expect(totalOf(order(item(1_000, 2, [1_500, 'APPROVED'])))).toBe(6_000);
    expect(totalOf(order(item(1_000, 2, [1_500, 'ACCEPTED'])))).toBe(7_000);
    expect(totalOf(order(item(1_000, 2, [1_500, 'DECLINED'])))).toBe(6_000);
  });

  it('keeps the fee while anything is left to deliver, and not longer', () => {
    const rejected = { ...item(1_000), status: 'REJECTED' as 'ACTIVE' | 'REJECTED' };
    expect(totalOf(order(rejected, item(500)))).toBe(4_500);
    expect(totalOf(order(rejected))).toBe(0);
    expect(totalOf({ ...order(item(500)), status: 'CANCELLED' })).toBe(0);
  });

  it('asks for a new order, and for the difference of approved substitutes', () => {
    expect(dueOf({ ...order(item(1_000)), status: 'AWAITING_PAYMENT' }, 0)).toBe(5_000);
    expect(dueOf(order(item(1_000)), 5_000)).toBe(0);
    const approved = item(1_000, 2, [1_500, 'APPROVED']);
    expect(dueOf(order(approved), 6_000)).toBe(1_000);
    expect(dueOf(order(approved, item(100, 1, [400, 'APPROVED'])), 6_100)).toBe(1_300);
    expect(dueOf({ ...order(approved), status: 'PACKED' }, 6_000)).toBe(0);
  });
});
