import { beforeEach, describe, expect, it } from 'vitest';
import type { RecordsPort } from '../ports/records.port.js';
import { expectPortError, type Setup } from './helpers.js';

export interface RecordsContractSetup {
  adapter: RecordsPort;
  /** A patient with reports, prescriptions and visits. */
  patientId: string;
}

export function describeRecordsContract(label: string, setup: Setup<RecordsContractSetup>): void {
  describe(`RecordsPort contract: ${label}`, () => {
    let ctx: RecordsContractSetup;
    beforeEach(async () => {
      ctx = await setup();
    });

    async function firstReport() {
      const [report] = await ctx.adapter.listReports(ctx.patientId);
      if (!report) throw new Error('The contract needs a patient with at least one report');
      return report;
    }

    it("lists only the patient's own reports, each with a category and release flag", async () => {
      const reports = await ctx.adapter.listReports(ctx.patientId);

      expect(reports.length).toBeGreaterThan(0);
      for (const report of reports) {
        expect(report.patientId).toBe(ctx.patientId);
        expect(report.category).toBeTruthy();
        expect([true, false, null]).toContain(report.releasedToPatient);
      }
    });

    it('returns a report by ID, and null for an unknown ID', async () => {
      const report = await firstReport();

      await expect(ctx.adapter.getReport(report.reportId)).resolves.toEqual(report);
      await expect(ctx.adapter.getReport('RPT-DOES-NOT-EXIST')).resolves.toBeNull();
    });

    it('returns a report as a PDF', async () => {
      const pdf = await ctx.adapter.getReportPdf((await firstReport()).reportId);

      expect(pdf.contentType).toBe('application/pdf');
      expect(new TextDecoder().decode(pdf.data.slice(0, 5))).toBe('%PDF-');
    });

    it('reports NOT_FOUND for the PDF of an unknown report', async () => {
      await expectPortError(ctx.adapter.getReportPdf('RPT-DOES-NOT-EXIST'), 'NOT_FOUND');
    });

    it("lists the patient's prescriptions and visits", async () => {
      const prescriptions = await ctx.adapter.listPrescriptions(ctx.patientId);
      const visits = await ctx.adapter.listVisits(ctx.patientId);

      expect(prescriptions.length).toBeGreaterThan(0);
      for (const prescription of prescriptions) {
        expect(prescription.patientId).toBe(ctx.patientId);
        expect(prescription.items.length).toBeGreaterThan(0);
      }
      await expect(ctx.adapter.getPrescription(prescriptions[0]!.prescriptionId)).resolves.toEqual(
        prescriptions[0],
      );
      expect(visits.length).toBeGreaterThan(0);
      expect(visits.every((visit) => visit.patientId === ctx.patientId)).toBe(true);
    });
  });
}
