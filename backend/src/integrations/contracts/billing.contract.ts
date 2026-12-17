import { beforeEach, describe, expect, it } from 'vitest';
import type { BillingPort, PaymentPosting } from '../ports/billing.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface BillingContractSetup {
  adapter: BillingPort;
  patientId: string;
  /** One of the patient's bills with a balance of at least ₹5. */
  openBillId: string;
  /** A patient with an advance deposit request. */
  depositPatientId: string;
}

export function describeBillingContract(label: string, setup: Setup<BillingContractSetup>): void {
  describe(`BillingPort contract: ${label}`, () => {
    let ctx: BillingContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    function payment(gatewayPaymentId: string, amountPaise = 100): PaymentPosting {
      return {
        target: { type: 'bill', billId: ctx.openBillId },
        amountPaise,
        gatewayPaymentId,
        paidAt: new Date().toISOString(),
      };
    }

    async function openBill() {
      const bill = await ctx.adapter.getBill(ctx.openBillId);
      if (!bill) throw new Error(`Bill ${ctx.openBillId} not found`);
      return bill;
    }

    it("lists the patient's bills with consistent totals", async () => {
      const bills = await ctx.adapter.listBills(ctx.patientId);

      expect(bills.map((bill) => bill.billId)).toContain(ctx.openBillId);
      for (const bill of bills) {
        expect(bill.patientId).toBe(ctx.patientId);
        expect(bill.gstin).toMatch(/^\d{2}[A-Z0-9]{13}$/);
        const linesTotal = bill.lines.reduce(
          (sum, line) => sum + line.amountPaise + line.gstPaise,
          0,
        );
        expect(bill.totalPaise).toBe(linesTotal);
        expect(bill.balancePaise).toBe(
          bill.totalPaise - bill.insuranceCoveredPaise - bill.paidPaise,
        );
      }
    });

    it('lists advance deposits', async () => {
      const deposits = await ctx.adapter.listAdvanceDeposits(ctx.depositPatientId);

      expect(deposits.length).toBeGreaterThan(0);
      expect(deposits.every((deposit) => deposit.patientId === ctx.depositPatientId)).toBe(true);
    });

    it('records a partial payment against a bill', async () => {
      const before = await openBill();

      const receipt = await ctx.adapter.postPayment(payment('pay_contract_partial'));

      expect(receipt).toMatchObject({
        amountPaise: 100,
        target: { type: 'bill', billId: ctx.openBillId },
      });
      const after = await openBill();
      expect(after.balancePaise).toBe(before.balancePaise - 100);
      expect(after.paidPaise).toBe(before.paidPaise + 100);
      expect(after.status).toBe('part-paid');
    });

    it('records the same gateway payment only once', async () => {
      const first = await ctx.adapter.postPayment(payment('pay_contract_repeat'));
      const { balancePaise } = await openBill();

      await expect(ctx.adapter.postPayment(payment('pay_contract_repeat'))).resolves.toEqual(first);
      expect((await openBill()).balancePaise).toBe(balancePaise);
    });

    it('rejects a payment larger than the balance', async () => {
      const { balancePaise } = await openBill();

      await expectPortError(
        ctx.adapter.postPayment(payment('pay_contract_over', balancePaise + 1)),
        'REJECTED',
      );
    });

    it('returns a receipt PDF, and NOT_FOUND for an unknown receipt', async () => {
      const receipt = await ctx.adapter.postPayment(payment('pay_contract_receipt'));
      const pdf = await ctx.adapter.getReceiptPdf(receipt.receiptId);

      expect(pdf.contentType).toBe('application/pdf');
      await expectPortError(ctx.adapter.getReceiptPdf('RCPT-DOES-NOT-EXIST'), 'NOT_FOUND');
    });
  });
}
