import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { PortError, type DocumentFile } from '../ports/common.js';
import {
  BillingPort,
  type AdvanceDeposit,
  type Bill,
  type PaymentPosting,
  type Receipt,
} from '../ports/billing.port.js';
import { buildMockPdf } from './mock-pdf.js';
import {
  buildBill,
  buildBills,
  buildDeposits,
  INPATIENT_LINES,
  mapById,
} from './fixtures/index.js';

@Injectable()
export class MockBillingAdapter implements BillingPort {
  protected readonly bills: Map<string, Bill>;
  protected readonly deposits: Map<string, AdvanceDeposit>;
  /** Receipts by gateway payment ID, so posting the same payment twice is harmless. */
  protected readonly receipts = new Map<string, Receipt>();

  constructor() {
    const now = new Date();
    this.bills = mapById(buildBills(now), 'billId');
    this.deposits = mapById(buildDeposits(now), 'depositId');
    // What was paid at the counter.
    for (const { billId, paidPaise, issuedAt } of this.bills.values()) {
      if (!paidPaise) continue;
      this.receipts.set(`counter-${billId}`, {
        receiptId: `RCPT-${billId}`,
        target: { type: 'bill', billId },
        amountPaise: paidPaise,
        paidAt: issuedAt,
      });
    }
  }

  async listBills(patientId: string): Promise<Bill[]> {
    return [...this.bills.values()].filter((bill) => bill.patientId === patientId);
  }

  async getBill(billId: string): Promise<Bill | null> {
    return this.bills.get(billId) ?? null;
  }

  async listAdvanceDeposits(patientId: string): Promise<AdvanceDeposit[]> {
    return [...this.deposits.values()].filter((deposit) => deposit.patientId === patientId);
  }

  async listOpenDeposits(): Promise<AdvanceDeposit[]> {
    return [...this.deposits.values()].filter((deposit) => deposit.status === 'open');
  }

  async postPayment(posting: PaymentPosting): Promise<Receipt> {
    const existing = this.receipts.get(posting.gatewayPaymentId);
    if (existing) return existing;

    if (posting.target.type === 'bill') {
      const bill = this.bills.get(posting.target.billId);
      if (!bill) throw new PortError('NOT_FOUND', `Bill ${posting.target.billId} not found`);
      if (posting.amountPaise > bill.balancePaise) {
        throw new PortError('REJECTED', 'Payment is more than the balance due');
      }
      const paidPaise = bill.paidPaise + posting.amountPaise;
      const balancePaise = bill.balancePaise - posting.amountPaise;
      this.bills.set(bill.billId, {
        ...bill,
        paidPaise,
        balancePaise,
        status: balancePaise === 0 ? 'paid' : 'part-paid',
      });
    } else {
      const deposit = this.deposits.get(posting.target.depositId);
      if (!deposit)
        throw new PortError('NOT_FOUND', `Deposit ${posting.target.depositId} not found`);
      const isOver = posting.amountPaise > deposit.requestedPaise - deposit.paidPaise;
      if (deposit.status === 'closed' || isOver) {
        throw new PortError('REJECTED', 'Payment is more than the deposit still needed');
      }
      this.deposits.set(deposit.depositId, {
        ...deposit,
        paidPaise: deposit.paidPaise + posting.amountPaise,
      });
    }

    const receipt: Receipt = {
      receiptId: randomUUID(),
      target: posting.target,
      amountPaise: posting.amountPaise,
      paidAt: posting.paidAt,
    };
    this.receipts.set(posting.gatewayPaymentId, receipt);
    return receipt;
  }

  /**
   * Test and local-development helper, not part of the port: ends an inpatient stay. The final
   * bill deducts the deposits paid for it, and the requests are closed.
   */
  issueFinalBill(admissionId: string): Bill {
    const ofStay = [...this.deposits.values()].filter((item) => item.admissionId === admissionId);
    const [first] = ofStay;
    if (!first) throw new PortError('NOT_FOUND', `Admission ${admissionId} not found`);
    const bill = buildBill({
      billId: `BILL-${admissionId}`,
      patientId: first.patientId,
      branchId: first.branchId,
      kind: 'inpatient',
      admissionId,
      issuedAt: new Date().toISOString(),
      lines: INPATIENT_LINES,
      insuranceCoveredPaise: 0,
      deposits: ofStay
        .filter(({ paidPaise }) => paidPaise > 0)
        .map(({ depositId, paidPaise }) => ({ depositId, amountPaise: paidPaise })),
      paidPaise: 0,
    });
    this.bills.set(bill.billId, bill);
    for (const deposit of ofStay) {
      this.deposits.set(deposit.depositId, { ...deposit, status: 'closed' });
    }
    return bill;
  }

  async listReceipts(patientId: string): Promise<Receipt[]> {
    return [...this.receipts.values()].filter(({ target }) => {
      const paidFor =
        target.type === 'bill'
          ? this.bills.get(target.billId)
          : this.deposits.get(target.depositId);
      return paidFor?.patientId === patientId;
    });
  }

  async getReceiptPdf(receiptId: string): Promise<DocumentFile> {
    const found = [...this.receipts.values()].some((receipt) => receipt.receiptId === receiptId);
    if (!found) throw new PortError('NOT_FOUND', `Receipt ${receiptId} not found`);
    return {
      fileName: `receipt-${receiptId}.pdf`,
      contentType: 'application/pdf',
      data: buildMockPdf([`Mock receipt ${receiptId}`]),
    };
  }
}
