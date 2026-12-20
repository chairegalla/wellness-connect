import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { NewConsultation, RecordsPort, Visit } from '../ports/records.port.js';
import { expectIsoDateTime, expectPortError, type Setup } from './helpers.js';

export interface RecordsContractSetup {
  adapter: RecordsPort;
  /** A patient with reports, prescriptions, and visits with and without a discharge summary. */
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
        expectIsoDateTime(report.changedAt);
        // Decides who is told about the report, so a final one always needs it.
        if (report.status === 'final') expectIsoDateTime(report.reportedAt!);
        if (report.status === 'pending') expect(report.results).toEqual([]);
      }
    });

    it('lists the reports changed since a time, including that moment, without results', async () => {
      const { reportId, changedAt } = await firstReport();

      const changes = await ctx.adapter.listReportChanges(changedAt);

      expect(changes.find((change) => change.reportId === reportId)).toMatchObject({ changedAt });
      for (const change of changes) {
        expect(change).not.toHaveProperty('results');
        expect(Date.parse(change.changedAt)).toBeGreaterThanOrEqual(Date.parse(changedAt));
      }
      const later = new Date(Date.parse(changedAt) + 1).toISOString();
      const ids = (await ctx.adapter.listReportChanges(later)).map((change) => change.reportId);
      expect(ids).not.toContain(reportId);
    });

    it('returns a report by ID, and null for an unknown ID', async () => {
      const report = await firstReport();

      await expect(ctx.adapter.getReport(report.reportId)).resolves.toEqual(report);
      await expect(ctx.adapter.getReport('RPT-DOES-NOT-EXIST')).resolves.toBeNull();
    });

    it('returns a report, a prescription and a discharge summary as a PDF', async () => {
      const { adapter, patientId } = ctx;
      const [prescription] = await adapter.listPrescriptions(patientId);
      const visits = await adapter.listVisits(patientId);
      const admission = visits.find(({ hasDischargeSummary }) => hasDischargeSummary);

      for (const pdf of [
        await adapter.getReportPdf((await firstReport()).reportId),
        await adapter.getPrescriptionPdf(prescription!.prescriptionId),
        await adapter.getDischargeSummaryPdf(admission!.visitId),
      ]) {
        expect(pdf.contentType).toBe('application/pdf');
        expect(new TextDecoder().decode(pdf.data.slice(0, 5))).toBe('%PDF-');
      }
    });

    it('adds a video consultation to the records once, with its prescription', async () => {
      const { adapter, patientId } = ctx;
      const [{ doctorId, branchId }] = (await adapter.listVisits(patientId)) as [Visit];
      const consultation: NewConsultation = {
        reference: randomUUID(),
        appointmentId: 'AP-CONTRACT',
        patientId,
        doctorId,
        branchId,
        startedAt: '2026-12-01T12:30:00.000Z',
        endedAt: '2026-12-01T12:45:00.000Z',
        summary: 'Rest for two days.',
        medicines: [
          {
            medicineName: 'Paracetamol 650 mg',
            ingredients: ['Paracetamol'],
            dose: '1 tablet',
            frequency: 'When needed',
            timing: [],
            refillable: false,
          },
        ],
      };

      const saved = await adapter.saveConsultation(consultation);

      await expect(adapter.saveConsultation(consultation)).resolves.toEqual(saved);
      await expect(adapter.getVisit(saved.visitId)).resolves.toMatchObject({
        patientId,
        type: 'teleconsultation',
        summary: 'Rest for two days.',
      });
      const prescription = await adapter.getPrescription(saved.prescriptionId!);
      expect(prescription).toMatchObject({ patientId, items: [consultation.medicines[0]] });
      const ids = (await adapter.listVisits(patientId)).map(({ visitId }) => visitId);
      expect(ids.filter((id) => id === saved.visitId)).toHaveLength(1);
      const without = { ...consultation, reference: randomUUID(), medicines: [] };
      await expect(adapter.saveConsultation(without)).resolves.toMatchObject({
        prescriptionId: null,
      });
    });

    it('reports NOT_FOUND for a PDF that does not exist', async () => {
      const { adapter, patientId } = ctx;
      const visits = await adapter.listVisits(patientId);
      const visit = visits.find(({ hasDischargeSummary }) => !hasDischargeSummary);

      await expectPortError(adapter.getReportPdf('DOES-NOT-EXIST'), 'NOT_FOUND');
      await expectPortError(adapter.getPrescriptionPdf('DOES-NOT-EXIST'), 'NOT_FOUND');
      await expectPortError(adapter.getDischargeSummaryPdf('DOES-NOT-EXIST'), 'NOT_FOUND');
      await expectPortError(adapter.getDischargeSummaryPdf(visit!.visitId), 'NOT_FOUND');
    });

    it("lists the patient's prescriptions and visits", async () => {
      const prescriptions = await ctx.adapter.listPrescriptions(ctx.patientId);
      const visits = await ctx.adapter.listVisits(ctx.patientId);

      expect(prescriptions.length).toBeGreaterThan(0);
      for (const prescription of prescriptions) {
        expect(prescription.patientId).toBe(ctx.patientId);
        expect(prescription.items.length).toBeGreaterThan(0);
        const itemIds = prescription.items.map(({ itemId }) => itemId);
        expect(new Set(itemIds).size).toBe(itemIds.length);
      }
      await expect(ctx.adapter.getPrescription(prescriptions[0]!.prescriptionId)).resolves.toEqual(
        prescriptions[0],
      );
      expect(visits.length).toBeGreaterThan(0);
      expect(visits.every((visit) => visit.patientId === ctx.patientId)).toBe(true);
      await expect(ctx.adapter.getVisit(visits[0]!.visitId)).resolves.toEqual(visits[0]);
      await expect(ctx.adapter.getPrescription('DOES-NOT-EXIST')).resolves.toBeNull();
      await expect(ctx.adapter.getVisit('DOES-NOT-EXIST')).resolves.toBeNull();
    });
  });
}
