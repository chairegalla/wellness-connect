import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfText } from '../testing/pdf-text.js';
import { PdfWriter } from './pdf-writer.js';
import { buildReceipt, type ReceiptContent } from './receipt-pdf.js';

const CONTENT: ReceiptContent = {
  receiptNumber: '0197-receipt',
  branch: {
    branchId: 'BR-AMP',
    name: 'Wellness Hospitals - Ameerpet',
    city: 'Hyderabad',
    address: 'Opposite Lal Bungalow, Ameerpet',
    phone: '+914000000100',
  },
  patientName: 'Asha Kumari',
  paidFor: 'Consultation fee, booking AP-7001',
  amountPaise: 12_000_050,
  method: 'netbanking',
  gatewayPaymentId: 'pay_1',
  paidAt: new Date('2026-12-31T20:00:00Z'),
};

describe('buildReceipt', () => {
  it('says who paid what, when and how', async () => {
    const text = await pdfText(await buildReceipt(CONTENT));

    expect(text).toContain('0197-receipt');
    expect(text).toContain('Asha Kumari');
    expect(text).toContain('Rs 1,20,000.50');
    expect(text).toContain('Net banking');
    // The day in India, where the new year has begun.
    expect(text).toMatch(/1 Jan 2027/);
  });

  it('works for a name in letters that the font does not have', async () => {
    const text = await pdfText(await buildReceipt({ ...CONTENT, patientName: 'ఆశ Kumari ₹' }));

    expect(text).toMatch(/^\?+ Kumari \?$/m);
  });

  it('works when the branch and the method are not known', async () => {
    const text = await pdfText(await buildReceipt({ ...CONTENT, branch: null, method: null }));

    expect(text).toContain('Wellness Hospitals');
    expect(text).toContain('Online payment');
  });
});

describe('PdfWriter', () => {
  it('goes on below, and on new pages, instead of writing over the edge', async () => {
    const pdf = await PdfWriter.create('Test');
    const long = `${'A very long description of a medicine '.repeat(5)}${'x'.repeat(200)}`;
    for (let row = 0; row < 40; row += 1) {
      pdf.row([long, `${row}.00`], [{ share: 0.5 }, { share: 0.5, align: 'right' }]);
    }

    const data = await pdf.save();

    expect((await PDFDocument.load(data)).getPageCount()).toBeGreaterThan(1);
    const text = await pdfText(data);
    expect(text).toContain('39.00');
    expect(Math.max(...text.split('\n').map(({ length }) => length))).toBeLessThan(70);
    expect(text.split('x').length - 1).toBe(200 * 40);
  });
});
