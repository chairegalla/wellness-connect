import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NewPharmacyOrder, PharmacyOrder, PharmacyPort } from '../ports/pharmacy.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface PharmacyContractSetup {
  adapter: PharmacyPort;
  patientId: string;
  branchId: string;
  /** Text that matches `orderableMedicineId` by its generic name. */
  searchText: string;
  orderableMedicineId: string;
  restrictedMedicineId: string;
  /** Two medicines of the same composition, form and strength. */
  outOfStock: { medicineId: string; substituteId: string };
  /** What the pharmacy's staff do. The first one returns the ID of the proposal. */
  proposeSubstitute: (
    order: PharmacyOrder,
    medicineId: string,
    substituteId: string,
  ) => Promise<string>;
  rejectItem: (order: PharmacyOrder, medicineId: string) => Promise<unknown>;
  pack: (order: PharmacyOrder) => Promise<unknown>;
}

export function describePharmacyContract(label: string, setup: Setup<PharmacyContractSetup>): void {
  describe(`PharmacyPort contract: ${label}`, () => {
    let ctx: PharmacyContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    function order(...medicineIds: string[]): NewPharmacyOrder {
      return {
        reference: randomUUID(),
        patientId: ctx.patientId,
        branchId: ctx.branchId,
        items: medicineIds.map((medicineId) => ({ medicineId, quantity: 1 })),
        fulfilment: 'pickup',
        prescriptionIds: [],
        prescriptionFiles: [],
      };
    }
    const place = (...medicineIds: string[]) => ctx.adapter.placeOrder(order(...medicineIds));
    const read = async ({ orderId }: PharmacyOrder) => (await ctx.adapter.getOrder(orderId))!;

    it('lists the pharmacy of the branch, with whole amounts', async () => {
      const pharmacies = await ctx.adapter.listPharmacies();

      expect(pharmacies.map(({ branchId }) => branchId)).toContain(ctx.branchId);
      for (const { phone, delivery } of pharmacies) {
        expect(phone).toBeTruthy();
        if (!delivery) continue;
        expect(Number.isInteger(delivery.feePaise)).toBe(true);
        expect(Number.isInteger(delivery.minimumPaise)).toBe(true);
        expect(delivery.pincodes.every((pincode) => /^\d{6}$/.test(pincode))).toBe(true);
      }
    });

    it('finds medicines by generic name, ignoring case', async () => {
      const results = await ctx.adapter.searchCatalog(ctx.searchText.toUpperCase(), ctx.branchId);

      expect(results.map((medicine) => medicine.medicineId)).toContain(ctx.orderableMedicineId);
      expect(results.every((medicine) => Number.isInteger(medicine.pricePaise))).toBe(true);
    });

    it('reads medicines by ID, without those that it does not know', async () => {
      const ids = [ctx.orderableMedicineId, 'MED-DOES-NOT-EXIST'];
      const medicines = await ctx.adapter.getMedicines(ids, ctx.branchId);

      expect(medicines.map(({ medicineId }) => medicineId)).toEqual([ctx.orderableMedicineId]);
    });

    it('reports stock for every medicine asked about, in the same order', async () => {
      const ids = [ctx.orderableMedicineId, ctx.restrictedMedicineId];
      const stock = await ctx.adapter.checkStock(ids, ctx.branchId);

      expect(stock.map((level) => level.medicineId)).toEqual(ids);
      expect(stock.every((level) => level.branchId === ctx.branchId && level.available >= 0)).toBe(
        true,
      );
    });

    it('places an order that can then be read back, once for each reference', async () => {
      const request = order(ctx.orderableMedicineId);
      const placed = await ctx.adapter.placeOrder(request);

      expect(placed).toMatchObject({ reference: request.reference, status: 'placed' });
      expect(placed.items).toEqual([{ ...request.items[0], status: 'active' }]);
      await expect(read(placed)).resolves.toEqual(placed);
      await expect(ctx.adapter.placeOrder(request)).resolves.toEqual(placed);
    });

    it('lists the orders that changed since a time', async () => {
      const placed = await place(ctx.orderableMedicineId);
      const after = new Date(Date.parse(placed.updatedAt) + 60_000).toISOString();

      await expect(ctx.adapter.listOrderChanges(placed.updatedAt)).resolves.toContainEqual(placed);
      await expect(ctx.adapter.listOrderChanges(after)).resolves.toEqual([]);
    });

    it('rejects an order for a restricted medicine', async () => {
      await expectPortError(place(ctx.restrictedMedicineId), 'REJECTED');
    });

    it('cancels an order once, then refuses to cancel it again', async () => {
      const { orderId } = await place(ctx.orderableMedicineId);

      await expect(ctx.adapter.cancelOrder(orderId, 'Changed my mind')).resolves.toMatchObject({
        status: 'cancelled',
      });
      await expectPortError(ctx.adapter.cancelOrder(orderId, 'Again'), 'CONFLICT');
    });

    it('refuses to cancel an order that is packed', async () => {
      const placed = await place(ctx.orderableMedicineId);
      await ctx.pack(placed);

      await expectPortError(ctx.adapter.cancelOrder(placed.orderId, 'Too late'), 'CONFLICT');
      await expect(read(placed)).resolves.toMatchObject({ status: 'packed' });
    });

    it('holds an order with a rejected item, and goes on without it when told to', async () => {
      const placed = await place(ctx.orderableMedicineId, ctx.outOfStock.medicineId);
      await expectPortError(ctx.adapter.resumeOrder(placed.orderId), 'CONFLICT');
      await ctx.rejectItem(placed, ctx.orderableMedicineId);

      const held = await read(placed);
      expect(held.status).toBe('on-hold');
      expect(held.message).toBeTruthy();
      expect(held.items.map(({ status }) => status)).toEqual(['rejected', 'active']);
      const { status } = await ctx.adapter.resumeOrder(placed.orderId);
      expect(['placed', 'verified']).toContain(status);
    });

    it('uses a substitute once the patient approves it', async () => {
      const { medicineId, substituteId } = ctx.outOfStock;
      const placed = await place(medicineId);
      const id = await ctx.proposeSubstitute(placed, medicineId, substituteId);

      const [proposed] = (await read(placed)).items;
      expect(proposed!.substitution).toMatchObject({
        substitutionId: id,
        status: 'proposed',
        medicine: { medicineId: substituteId },
      });
      const approved = await ctx.adapter.answerSubstitution(placed.orderId, id, true);
      expect(approved.items).toMatchObject([
        { status: 'active', substitution: { status: 'approved' } },
      ]);
      await expect(ctx.adapter.answerSubstitution(placed.orderId, id, true)).resolves.toMatchObject(
        { items: approved.items },
      );
      await expectPortError(ctx.adapter.answerSubstitution(placed.orderId, id, false), 'CONFLICT');
    });

    it('removes an item whose substitute is declined, and cancels when none is left', async () => {
      const { medicineId, substituteId } = ctx.outOfStock;
      for (const [medicineIds, status] of [
        [[medicineId, ctx.orderableMedicineId], 'placed'],
        [[medicineId], 'cancelled'],
      ] as const) {
        const placed = await place(...medicineIds);
        const id = await ctx.proposeSubstitute(placed, medicineId, substituteId);

        const answered = await ctx.adapter.answerSubstitution(placed.orderId, id, false);

        expect(answered.status).toBe(status);
        expect(answered.items[0]!.status).toBe('removed');
      }
    });

    it('returns null for an unknown order', async () => {
      await expect(ctx.adapter.getOrder('ORD-DOES-NOT-EXIST')).resolves.toBeNull();
    });
  });
}
