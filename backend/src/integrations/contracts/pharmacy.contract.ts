import { beforeEach, describe, expect, it } from 'vitest';
import type { NewPharmacyOrder, PharmacyPort } from '../ports/pharmacy.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface PharmacyContractSetup {
  adapter: PharmacyPort;
  patientId: string;
  branchId: string;
  /** Text that matches `orderableMedicineId` by its generic name. */
  searchText: string;
  orderableMedicineId: string;
  restrictedMedicineId: string;
}

export function describePharmacyContract(label: string, setup: Setup<PharmacyContractSetup>): void {
  describe(`PharmacyPort contract: ${label}`, () => {
    let ctx: PharmacyContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    function order(medicineId: string): NewPharmacyOrder {
      return {
        patientId: ctx.patientId,
        branchId: ctx.branchId,
        items: [{ medicineId, quantity: 1, substituteAllowed: true }],
        fulfilment: 'pickup',
        prescriptionIds: [],
      };
    }

    it('finds medicines by generic name, ignoring case', async () => {
      const results = await ctx.adapter.searchCatalog(ctx.searchText.toUpperCase(), ctx.branchId);

      expect(results.map((medicine) => medicine.medicineId)).toContain(ctx.orderableMedicineId);
      expect(results.every((medicine) => Number.isInteger(medicine.pricePaise))).toBe(true);
    });

    it('reports stock for every medicine asked about, in the same order', async () => {
      const ids = [ctx.orderableMedicineId, ctx.restrictedMedicineId];
      const stock = await ctx.adapter.checkStock(ids, ctx.branchId);

      expect(stock.map((level) => level.medicineId)).toEqual(ids);
      expect(stock.every((level) => level.branchId === ctx.branchId && level.available >= 0)).toBe(
        true,
      );
    });

    it('places an order that can then be read back', async () => {
      const placed = await ctx.adapter.placeOrder(order(ctx.orderableMedicineId));

      expect(placed.orderId).toBeTruthy();
      expect(placed.status).not.toBe('cancelled');
      await expect(ctx.adapter.getOrder(placed.orderId)).resolves.toEqual(placed);
    });

    it('lists the orders of one patient only', async () => {
      const placed = await ctx.adapter.placeOrder(order(ctx.orderableMedicineId));

      await expect(ctx.adapter.listOrders(placed.patientId)).resolves.toContainEqual(placed);
      await expect(ctx.adapter.listOrders('MRN-DOES-NOT-EXIST')).resolves.toEqual([]);
    });

    it('rejects an order for a restricted medicine', async () => {
      await expectPortError(ctx.adapter.placeOrder(order(ctx.restrictedMedicineId)), 'REJECTED');
    });

    it('cancels an order once, then refuses to cancel it again', async () => {
      const placed = await ctx.adapter.placeOrder(order(ctx.orderableMedicineId));

      await expect(
        ctx.adapter.cancelOrder(placed.orderId, 'Changed my mind'),
      ).resolves.toMatchObject({ status: 'cancelled' });
      await expectPortError(ctx.adapter.cancelOrder(placed.orderId, 'Again'), 'CONFLICT');
    });

    it('returns null for an unknown order', async () => {
      await expect(ctx.adapter.getOrder('ORD-DOES-NOT-EXIST')).resolves.toBeNull();
    });
  });
}
