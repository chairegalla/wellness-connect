import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfText } from '../testing/pdf-text.js';
import { PdfWriter } from './pdf-writer.js';
import { buildReceipt, buildTaxInvoice, type ReceiptContent } from './receipt-pdf.js';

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

describe('buildTaxInvoice', () => {
  const bill = {
    billId: 'BILL-8004',
    gstin: '36AAACW1234F1Z5',
    // Already the 21st in India.
    issuedAt: '2026-12-20T20:00:00Z',
    lines: [
      {
        description: 'Paracetamol 650 mg',
        amountPaise: 2_857,
        gstPercent: 12,
        gstPaise: 343,
        hsnCode: '3004',
      },
      { description: 'Protein powder', amountPaise: 100_000, gstPercent: 18, gstPaise: 18_000 },
      {
        description: 'Consultation',
        amountPaise: 60_000,
        gstPercent: 0,
        gstPaise: 0,
        hsnCode: '9993',
      },
    ],
    totalPaise: 181_200,
    insuranceCoveredPaise: 0,
    deposits: [],
  };

  it('shows the GSTIN, the rate and tax of each item, and the total tax', async () => {
    const text = await pdfText(await buildTaxInvoice({ ...CONTENT, bill }));
    const pieces = text.split('\n');
    const after = (label: string, count = 1) => {
      const start = pieces.indexOf(label) + 1;
      return pieces.slice(start, start + count);
    };

    expect(pieces).toContain('Tax invoice');
    expect(pieces).toContain('GSTIN 36AAACW1234F1Z5');
    expect(after('Invoice number')).toEqual(['BILL-8004']);
    expect(after('Invoice date')).toEqual(['21 Dec 2026']);
    expect(after('Patient')).toEqual(['Asha Kumari']);
    expect(after('Paracetamol 650 mg', 5)).toEqual([
      '3004',
      'Rs 28.57',
      '12%',
      'Rs 3.43',
      'Rs 32.00',
    ]);
    expect(after('Protein powder', 5)).toEqual([
      '-',
      'Rs 1,000.00',
      '18%',
      'Rs 180.00',
      'Rs 1,180.00',
    ]);
    expect(after('Consultation', 5)).toEqual(['9993', 'Rs 600.00', '0%', 'Rs 0.00', 'Rs 600.00']);
    expect(after('Amount before tax')).toEqual(['Rs 1,628.57']);
    // An odd paisa goes to one of the halves, so that they add up.
    expect(after('CGST')).toEqual(['Rs 91.71']);
    expect(after('SGST')).toEqual(['Rs 91.72']);
    expect(after('Total tax')).toEqual(['Rs 183.43']);
    expect(after('Invoice total')).toEqual(['Rs 1,812.00']);
    expect(after('Amount paid')).toEqual(['Rs 1,20,000.50']);
    expect(text).not.toContain('insurance');
    expect(text).not.toContain('deposits');
  });

  it('shows what the insurer covers and the deposits', async () => {
    const deposits = [
      { depositId: 'DEP-1', amountPaise: 10_000 },
      { depositId: 'DEP-2', amountPaise: 5_000 },
    ];
    const text = await pdfText(
      await buildTaxInvoice({
        ...CONTENT,
        bill: { ...bill, deposits, insuranceCoveredPaise: 2_000 },
      }),
    );

    expect(text).toMatch(/Covered by insurance\nRs 20\.00/);
    expect(text).toMatch(/Advance deposits paid\nRs 150\.00/);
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
