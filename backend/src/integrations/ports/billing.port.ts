import type { DocumentFile, IsoDateTime, Paise } from './common.js';

export interface BillLine {
  description: string;
  /** Without GST. */
  amountPaise: Paise;
  /** 0 for what is exempt, such as consultations and tests. */
  gstPercent: number;
  gstPaise: Paise;
  /** The goods or service code that a tax invoice has to show. */
  hsnCode?: string;
}

export interface Bill {
  billId: string;
  patientId: string;
  branchId: string;
  /** The branch's GST number, printed on the tax invoice. */
  gstin: string;
  kind: 'outpatient' | 'inpatient' | 'lab' | 'pharmacy';
  /** On the final bill of an inpatient stay. */
  admissionId?: string;
  issuedAt: IsoDateTime;
  lines: BillLine[];
  totalPaise: Paise;
  insuranceCoveredPaise: Paise;
  /** The advance deposits paid during the stay, which the final bill deducts. */
  deposits: { depositId: string; amountPaise: Paise }[];
  /** Payments for this bill, without the deposits. */
  paidPaise: Paise;
  /** The total less what the insurer covers, the deposits and the payments. */
  balancePaise: Paise;
  status: 'open' | 'part-paid' | 'paid' | 'cancelled';
}

/** An advance the hospital asks for during an inpatient stay. */
export interface AdvanceDeposit {
  depositId: string;
  patientId: string;
  branchId: string;
  admissionId: string;
  admittedAt: IsoDateTime;
  requestedAt: IsoDateTime;
  requestedPaise: Paise;
  paidPaise: Paise;
  dueAt?: IsoDateTime;
  /** `closed` once the final bill has been issued. It takes no more payments then. */
  status: 'open' | 'closed';
}

export type PaymentTarget =
  { type: 'bill'; billId: string } | { type: 'deposit'; depositId: string };

/** A payment the gateway has confirmed, to be recorded against a bill or deposit in the HIS. */
export interface PaymentPosting {
  target: PaymentTarget;
  amountPaise: Paise;
  gatewayPaymentId: string;
  paidAt: IsoDateTime;
}

export interface Receipt {
  receiptId: string;
  target: PaymentTarget;
  amountPaise: Paise;
  paidAt: IsoDateTime;
}

/** Bills, deposits and receipts, owned by the HIS billing module. */
export abstract class BillingPort {
  abstract listBills(patientId: string): Promise<Bill[]>;

  abstract getBill(billId: string): Promise<Bill | null>;

  abstract listAdvanceDeposits(patientId: string): Promise<AdvanceDeposit[]>;

  /** The open requests of all patients at all branches, to find the new ones. */
  abstract listOpenDeposits(): Promise<AdvanceDeposit[]>;

  /**
   * Must be safe to repeat: posting the same `gatewayPaymentId` twice returns the first receipt.
   * Throws `REJECTED` for more than what is due, and only if the payment was not recorded.
   */
  abstract postPayment(posting: PaymentPosting): Promise<Receipt>;

  /**
   * The receipts of a patient for bills and deposits, in any order. Also for what was paid at the
   * branch, and not for payments that were given back.
   */
  abstract listReceipts(patientId: string): Promise<Receipt[]>;

  abstract getReceiptPdf(receiptId: string): Promise<DocumentFile>;
}
