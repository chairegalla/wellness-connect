import type { DocumentFile, IsoDateTime, Paise } from './common.js';

export interface BillLine {
  description: string;
  amountPaise: Paise;
  gstPaise: Paise;
}

export interface Bill {
  billId: string;
  patientId: string;
  branchId: string;
  /** The branch's GST number, printed on the tax invoice. */
  gstin: string;
  kind: 'outpatient' | 'inpatient' | 'lab' | 'pharmacy';
  issuedAt: IsoDateTime;
  lines: BillLine[];
  totalPaise: Paise;
  insuranceCoveredPaise: Paise;
  paidPaise: Paise;
  balancePaise: Paise;
  status: 'open' | 'part-paid' | 'paid' | 'cancelled';
}

/** An advance the hospital asks for during an inpatient stay. */
export interface AdvanceDeposit {
  depositId: string;
  patientId: string;
  branchId: string;
  admissionId: string;
  requestedPaise: Paise;
  paidPaise: Paise;
  dueAt?: IsoDateTime;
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

  /** Must be safe to repeat: posting the same `gatewayPaymentId` twice returns the first receipt. */
  abstract postPayment(posting: PaymentPosting): Promise<Receipt>;

  abstract getReceiptPdf(receiptId: string): Promise<DocumentFile>;
}
