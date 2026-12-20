import type { BranchSummary } from './payment-view.js';
import { PdfWriter } from './pdf-writer.js';
import { formatRupees } from './rupees.js';

export interface PaidAmount {
  amountPaise: number;
  method: string | null;
  gatewayPaymentId: string;
  paidAt: Date;
}

export interface ReceiptContent extends PaidAmount {
  receiptNumber: string;
  branch: BranchSummary | null;
  patientName: string;
  /** For example "Consultation fee, booking AP-7001". */
  paidFor: string;
}

const DETAILS = [{ share: 0.3 }, { share: 0.7 }];
const METHODS: Record<string, string> = {
  upi: 'UPI',
  card: 'Card',
  netbanking: 'Net banking',
  wallet: 'Wallet',
};

/** A receipt for a payment that the hospital's billing system does not make one for. */
export async function buildReceipt(content: ReceiptContent): Promise<Uint8Array> {
  const pdf = await PdfWriter.create('Payment receipt');
  writeBranch(pdf, content.branch);
  pdf.gap();
  pdf.text('Payment receipt', { size: 14, bold: true });
  pdf.gap();
  pdf.row(['Receipt number', content.receiptNumber], DETAILS);
  pdf.row(['Received from', content.patientName], DETAILS);
  pdf.row(['For', content.paidFor], DETAILS);
  pdf.rule();
  writePayment(pdf, content);
  pdf.rule();
  writeFooter(pdf);
  return pdf.save();
}

function writeBranch(pdf: PdfWriter, branch: BranchSummary | null): void {
  pdf.text(branch?.name ?? 'Wellness Hospitals', { size: 14, bold: true });
  if (branch) pdf.text(`${branch.address} | ${branch.phone}`);
}

function writePayment(
  pdf: PdfWriter,
  { amountPaise, method, gatewayPaymentId, paidAt }: PaidAmount,
): void {
  pdf.row(['Amount paid', formatRupees(amountPaise)], DETAILS, { bold: true });
  pdf.row(['Paid on', formatTime(paidAt)], DETAILS);
  pdf.row(['Paid by', method ? (METHODS[method] ?? method) : 'Online payment'], DETAILS);
  pdf.row(['Payment reference', gatewayPaymentId], DETAILS);
}

function writeFooter(pdf: PdfWriter): void {
  pdf.text('This document was made by a computer and needs no signature.', { size: 8 });
}

/** In India, for example "21 Dec 2026, 9:30 am". */
function formatTime(time: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(time);
}
