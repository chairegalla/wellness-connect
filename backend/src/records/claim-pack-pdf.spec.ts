import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfText } from '../testing/pdf-text.js';
import { buildClaimPack, UnreadableDocumentError, type PackDocument } from './claim-pack-pdf.js';

async function pages(count: number): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (let page = 0; page < count; page += 1) document.addPage();
  return document.save();
}
const pack = (documents: PackDocument[]) =>
  buildClaimPack({
    patientName: 'Asha Kumari',
    patientId: 'MRN-1',
    branch: null,
    visitId: 'ADM-1',
    // Already the 2nd in India.
    startedAt: new Date('2026-12-01T20:00:00Z'),
    endedAt: new Date('2026-12-05T06:00:00Z'),
    documents,
  });
/** The cells of the row in the table of contents. */
async function rowOf(data: Uint8Array, title: string) {
  const pieces = (await pdfText(data)).split('\n');
  const start = pieces.indexOf(title) + 1;
  return pieces.slice(start, start + 2);
}

describe('buildClaimPack', () => {
  it('puts everything in one file, and says on which page each document starts', async () => {
    const data = await pack([
      { title: 'Bill B-1', data: await pages(2) },
      { title: 'Receipt R-1', data: await pages(1), amountPaise: 60_000 },
      { title: 'Discharge summary', data: null },
      { title: 'Report: HbA1c', data: await pages(3) },
    ]);

    expect((await PDFDocument.load(data)).getPageCount()).toBe(7);
    const text = await pdfText(data);
    expect(text).toContain('2 Dec 2026 to 5 Dec 2026');
    expect((await rowOf(data, 'Bill B-1'))[0]).toBe('2');
    expect(await rowOf(data, 'Receipt R-1')).toEqual(['Rs 600.00', '4']);
    expect((await rowOf(data, 'Discharge summary'))[0]).toBe('not ready');
    expect((await rowOf(data, 'Report: HbA1c'))[0]).toBe('5');
  });

  it('counts a cover that needs more than one page', async () => {
    const data = await pages(1);
    const many = Array.from({ length: 60 }, (_, index) => ({ title: `Receipt ${index}`, data }));
    const result = await pack(many);

    const all = (await PDFDocument.load(result)).getPageCount();
    expect(all).toBeGreaterThan(61);
    expect((await rowOf(result, 'Receipt 59'))[0]).toBe(String(all));
  });

  it('does not leave out a document that it cannot read', async () => {
    const data = new TextEncoder().encode('%PDF-1.7 broken');
    await expect(pack([{ title: 'Report', data }])).rejects.toThrow(UnreadableDocumentError);
  });
});
