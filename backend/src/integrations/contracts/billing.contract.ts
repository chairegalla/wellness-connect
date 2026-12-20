import { beforeEach, describe, expect, it } from 'vitest';
import type { BillingPort, PaymentPosting } from '../ports/billing.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface BillingContractSetup {
  adapter: BillingPort;
  patientId: string;
  /** One of the patient's bills with a balance of at least ₹5. */
  openBillId: string;
  /** A patient with an open advance deposit request, of which at least ₹5 is still to be paid. */
  depositPatientId: string;
  /** Issues the final bill of that patient's stay, and returns its ID. */
  issueFinalBill: (admissionId: string) => Promise<string>;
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

    async function openDeposit() {
      const deposits = await ctx.adapter.listAdvanceDeposits(ctx.depositPatientId);
      const deposit = deposits.find(({ status }) => status === 'open');
      if (!deposit) throw new Error('No open deposit');
      return deposit;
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
        for (const { amountPaise, gstPercent, gstPaise } of bill.lines) {
          expect(Math.abs(gstPaise - (amountPaise * gstPercent) / 100)).toBeLessThanOrEqual(1);
        }
        const depositsTotal = bill.deposits.reduce((sum, item) => sum + item.amountPaise, 0);
        expect(bill.totalPaise).toBe(linesTotal);
        expect(bill.balancePaise).toBe(
          bill.totalPaise - bill.insuranceCoveredPaise - depositsTotal - bill.paidPaise,
        );
      }
    });

    it('lists advance deposits', async () => {
      const deposits = await ctx.adapter.listAdvanceDeposits(ctx.depositPatientId);

      expect(deposits.length).toBeGreaterThan(0);
      expect(deposits.every((deposit) => deposit.patientId === ctx.depositPatientId)).toBe(true);
      const open = await ctx.adapter.listOpenDeposits();
      expect(open).toEqual(expect.arrayContaining([await openDeposit()]));
      expect(open.every(({ status }) => status === 'open')).toBe(true);
    });

    it('records a payment for a deposit, but not more than was asked for', async () => {
      const before = await openDeposit();
      const target = { type: 'deposit' as const, depositId: before.depositId };

      await ctx.adapter.postPayment({ ...payment('pay_contract_deposit'), target });

      const after = await openDeposit();
      expect(after.paidPaise).toBe(before.paidPaise + 100);
      const left = after.requestedPaise - after.paidPaise;
      await expectPortError(
        ctx.adapter.postPayment({ ...payment('pay_contract_deposit_over', left + 1), target }),
        'REJECTED',
      );
    });

    it('deducts the deposits from the final bill, and then takes no more of them', async () => {
      const { depositId, admissionId } = await openDeposit();
      const target = { type: 'deposit' as const, depositId };
      await ctx.adapter.postPayment({ ...payment('pay_contract_before_final'), target });
      const { paidPaise } = await openDeposit();

      const bill = (await ctx.adapter.getBill(await ctx.issueFinalBill(admissionId)))!;

      expect(bill).toMatchObject({
        admissionId,
        deposits: [{ depositId, amountPaise: paidPaise }],
      });
      expect(bill.balancePaise).toBe(
        bill.totalPaise - bill.insuranceCoveredPaise - paidPaise - bill.paidPaise,
      );
      await expectPortError(
        ctx.adapter.postPayment({ ...payment('pay_contract_after_final'), target }),
        'REJECTED',
      );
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

      await expect(ctx.adapter.listReceipts(ctx.patientId)).resolves.toContainEqual(receipt);
      expect(pdf.contentType).toBe('application/pdf');
      await expectPortError(ctx.adapter.getReceiptPdf('RCPT-DOES-NOT-EXIST'), 'NOT_FOUND');
    });
  });
}
