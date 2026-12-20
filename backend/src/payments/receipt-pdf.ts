import type { Bill } from '../integrations/ports/billing.port.js';
import type { BranchSummary } from './payment-view.js';
import { PdfWriter } from './pdf-writer.js';
import { formatRupees } from './rupees.js';

interface PaidAmount {
  branch: BranchSummary | null;
  patientName: string;
  amountPaise: number;
  method: string | null;
  gatewayPaymentId: string;
  paidAt: Date;
}

export interface ReceiptContent extends PaidAmount {
  receiptNumber: string;
  /** For example "Consultation fee, booking AP-7001". */
  paidFor: string;
}

export interface BillContent {
  branch: BranchSummary | null;
  patientName: string;
  bill: Pick<
    Bill,
    'billId' | 'gstin' | 'issuedAt' | 'lines' | 'totalPaise' | 'insuranceCoveredPaise' | 'deposits'
  >;
}

export type TaxInvoiceContent = PaidAmount & BillContent;

const DETAILS = [{ share: 0.3 }, { share: 0.7 }];
const RIGHT = 'right' as const;
const ITEMS = [
  { share: 0.34 },
  { share: 0.11 },
  { share: 0.16, align: RIGHT },
  { share: 0.1, align: RIGHT },
  { share: 0.13, align: RIGHT },
  { share: 0.16, align: RIGHT },
];
const TOTALS = [{ share: 0.7 }, { share: 0.3, align: RIGHT }];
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

/**
 * The GST tax invoice for a bill with taxable items, with one payment for it. The bill's number is
 * the invoice number, so every payment for the same bill gives the same invoice.
 */
export async function buildTaxInvoice(content: TaxInvoiceContent): Promise<Uint8Array> {
  const pdf = await PdfWriter.create('Tax invoice');
  writeBill(pdf, content, 'Tax invoice');
  writePayment(pdf, content);
  pdf.rule();
  writeFooter(pdf);
  return pdf.save();
}

/** A bill with all that was paid for it. With taxable items, it is the GST tax invoice. */
export async function buildBillPdf(
  content: BillContent & { bill: Pick<Bill, 'paidPaise' | 'balancePaise'> },
): Promise<Uint8Array> {
  const { lines, paidPaise, balancePaise } = content.bill;
  const title = lines.some(({ gstPaise }) => gstPaise > 0) ? 'Tax invoice' : 'Bill';
  const pdf = await PdfWriter.create(title);
  writeBill(pdf, content, title);
  pdf.row(['Paid', formatRupees(paidPaise)], TOTALS);
  pdf.row(['Left to pay', formatRupees(Math.max(0, balancePaise))], TOTALS, { bold: true });
  pdf.rule();
  writeFooter(pdf);
  return pdf.save();
}

function writeBill(
  pdf: PdfWriter,
  { bill, branch, patientName }: BillContent,
  title: 'Tax invoice' | 'Bill',
): void {
  const name = title === 'Bill' ? 'Bill' : 'Invoice';
  writeBranch(pdf, branch);
  pdf.text(`GSTIN ${bill.gstin}`, { bold: true });
  pdf.gap();
  pdf.text(title, { size: 14, bold: true });
  pdf.gap();
  pdf.row([`${name} number`, bill.billId], DETAILS);
  pdf.row([`${name} date`, formatDay(new Date(bill.issuedAt))], DETAILS);
  pdf.row(['Patient', patientName], DETAILS);
  // The first two digits of a GSTIN are the state, where the patient is treated or served.
  pdf.row(['Place of supply (state code)', bill.gstin.slice(0, 2)], DETAILS);
  pdf.rule();

  pdf.row(['Item', 'HSN/SAC', 'Amount', 'GST rate', 'GST', 'Total'], ITEMS, {
    bold: true,
    size: 9,
  });
  for (const { description, hsnCode, amountPaise, gstPercent, gstPaise } of bill.lines) {
    const amounts = [amountPaise, gstPaise, amountPaise + gstPaise].map(formatRupees);
    const [amount, gst, total] = amounts as [string, string, string];
    const cells = [description, hsnCode ?? '-', amount, `${gstPercent}%`, gst, total];
    pdf.row(cells, ITEMS, { size: 9 });
  }
  pdf.rule();

  const gstPaise = bill.lines.reduce((sum, line) => sum + line.gstPaise, 0);
  // Within one state, half of the tax goes to the centre and half to the state.
  const cgstPaise = Math.floor(gstPaise / 2);
  const depositsPaise = bill.deposits.reduce((sum, { amountPaise }) => sum + amountPaise, 0);
  const total = (label: string, paise: number, options?: { bold: boolean }) =>
    pdf.row([label, formatRupees(paise)], TOTALS, options);
  total('Amount before tax', bill.totalPaise - gstPaise);
  total('CGST', cgstPaise);
  total('SGST', gstPaise - cgstPaise);
  total('Total tax', gstPaise);
  total(`${name} total`, bill.totalPaise, { bold: true });
  if (bill.insuranceCoveredPaise > 0) total('Covered by insurance', bill.insuranceCoveredPaise);
  if (depositsPaise > 0) total('Advance deposits paid', depositsPaise);
  pdf.rule();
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

const INDIAN_DAY = { timeZone: 'Asia/Kolkata', dateStyle: 'medium' } as const;

/** In India, for example "21 Dec 2026". */
function formatDay(time: Date): string {
  return new Intl.DateTimeFormat('en-IN', INDIAN_DAY).format(time);
}

/** In India, for example "21 Dec 2026, 9:30 am". */
function formatTime(time: Date): string {
  return new Intl.DateTimeFormat('en-IN', { ...INDIAN_DAY, timeStyle: 'short' }).format(time);
}
