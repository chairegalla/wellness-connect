import { PDFDocument } from 'pdf-lib';
import type { BranchSummary } from '../payments/payment-view.js';
import { PdfWriter } from '../payments/pdf-writer.js';
import { formatRupees } from '../payments/rupees.js';

export interface PackDocument {
  title: string;
  /** Null when the hospital has not made it yet. */
  data: Uint8Array | null;
  /** Of a receipt. */
  amountPaise?: number;
}

export interface ClaimPackContent {
  patientName: string;
  patientId: string;
  branch: BranchSummary | null;
  visitId: string;
  startedAt: Date;
  endedAt: Date;
  documents: PackDocument[];
}

/** A document that cannot be copied, such as one with a password. A pack never hides that. */
export class UnreadableDocumentError extends Error {}

const DETAILS = [{ share: 0.3 }, { share: 0.7 }];
const CONTENTS = [{ share: 0.65 }, { share: 0.2 }, { share: 0.15, align: 'right' as const }];

/** One PDF of a cover page, with what is inside and on which page, and all of the documents. */
export async function buildClaimPack(content: ClaimPackContent): Promise<Uint8Array> {
  const sources = await Promise.all(
    content.documents.map(async ({ data }) => (data ? open(data) : null)),
  );
  const write = (coverPages: number) => writeCover(content, sources, coverPages);
  // The page numbers on the cover depend on how long the cover itself is.
  const draft = await PDFDocument.load(await write(1));
  const pack = await PDFDocument.load(await write(draft.getPageCount()));
  for (const source of sources) {
    if (!source) continue;
    const pages = await pack.copyPages(source, source.getPageIndices());
    for (const page of pages) pack.addPage(page);
  }
  return pack.save();
}

async function open(data: Uint8Array): Promise<PDFDocument> {
  try {
    const document = await PDFDocument.load(data);
    if (document.getPageCount() > 0) return document;
  } catch {
    // The reason can quote the document, so it is not passed on.
  }
  throw new UnreadableDocumentError('A document for a claim cannot be read');
}

async function writeCover(
  { patientName, patientId, branch, visitId, startedAt, endedAt, documents }: ClaimPackContent,
  sources: (PDFDocument | null)[],
  coverPages: number,
): Promise<Uint8Array> {
  const pdf = await PdfWriter.create('Documents for an insurance claim');
  pdf.text(branch?.name ?? 'Wellness Hospitals', { size: 14, bold: true });
  if (branch) pdf.text(`${branch.address} | ${branch.phone}`);
  pdf.gap();
  pdf.text('Documents for an insurance claim', { size: 14, bold: true });
  pdf.gap();
  const [first, last] = [formatDay(startedAt), formatDay(endedAt)];
  pdf.row(['Patient', patientName], DETAILS);
  pdf.row(['Patient number', patientId], DETAILS);
  pdf.row(['Visit number', visitId], DETAILS);
  pdf.row(['Treatment', first === last ? first : `${first} to ${last}`], DETAILS);
  pdf.rule();
  pdf.row(['Document', 'Amount', 'Page'], CONTENTS, { bold: true });
  let page = coverPages + 1;
  for (const [index, { title, amountPaise }] of documents.entries()) {
    const source = sources[index];
    const amount = amountPaise === undefined ? '' : formatRupees(amountPaise);
    pdf.row([title, amount, source ? String(page) : 'not ready'], CONTENTS);
    page += source?.getPageCount() ?? 0;
  }
  return pdf.save();
}

/** In India, for example "21 Dec 2026". */
function formatDay(time: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
  }).format(time);
}
