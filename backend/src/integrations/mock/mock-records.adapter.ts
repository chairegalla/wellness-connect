import { Injectable } from '@nestjs/common';
import { PortError, type DocumentFile, type IsoDateTime } from '../ports/common.js';
import {
  RecordsPort,
  type LabReport,
  type LabReportChange,
  type Prescription,
  type Visit,
} from '../ports/records.port.js';
import { buildPrescriptions, buildReports, buildVisits, mapById } from './fixtures/index.js';
import { buildMockPdf } from './mock-pdf.js';

@Injectable()
export class MockRecordsAdapter implements RecordsPort {
  protected readonly reports: Map<string, LabReport>;
  protected readonly prescriptions: Map<string, Prescription>;
  protected readonly visits: Map<string, Visit>;

  constructor() {
    const now = new Date();
    this.reports = mapById(buildReports(now), 'reportId');
    this.prescriptions = mapById(buildPrescriptions(now), 'prescriptionId');
    this.visits = mapById(buildVisits(now), 'visitId');
  }

  async listReports(patientId: string): Promise<LabReport[]> {
    return [...this.reports.values()].filter((report) => report.patientId === patientId);
  }

  async getReport(reportId: string): Promise<LabReport | null> {
    return this.reports.get(reportId) ?? null;
  }

  async listReportChanges(since: IsoDateTime): Promise<LabReportChange[]> {
    return [...this.reports.values()]
      .filter(({ changedAt }) => Date.parse(changedAt) >= Date.parse(since))
      .map(({ results: _results, ...change }) => change);
  }

  async getReportPdf(reportId: string): Promise<DocumentFile> {
    const report = this.reports.get(reportId);
    if (!report) throw new PortError('NOT_FOUND', `Report ${reportId} not found`);
    return pdf(reportId, [
      report.title,
      ...report.results.map(({ name, value, unit, referenceRange }) =>
        [`${name}: ${value}`, unit, referenceRange && `(${referenceRange})`]
          .filter(Boolean)
          .join(' '),
      ),
    ]);
  }

  async listPrescriptions(patientId: string): Promise<Prescription[]> {
    return [...this.prescriptions.values()].filter((item) => item.patientId === patientId);
  }

  async getPrescription(prescriptionId: string): Promise<Prescription | null> {
    return this.prescriptions.get(prescriptionId) ?? null;
  }

  async getPrescriptionPdf(prescriptionId: string): Promise<DocumentFile> {
    const prescription = this.prescriptions.get(prescriptionId);
    if (!prescription) throw new PortError('NOT_FOUND', `${prescriptionId} not found`);
    return pdf(prescriptionId, [
      'Prescription',
      ...prescription.items.map(
        ({ medicineName, dose, frequency }) => `${medicineName}: ${dose}, ${frequency}`,
      ),
    ]);
  }

  async listVisits(patientId: string): Promise<Visit[]> {
    return [...this.visits.values()].filter((visit) => visit.patientId === patientId);
  }

  async getVisit(visitId: string): Promise<Visit | null> {
    return this.visits.get(visitId) ?? null;
  }

  async getDischargeSummaryPdf(visitId: string): Promise<DocumentFile> {
    const visit = this.visits.get(visitId);
    if (!visit?.hasDischargeSummary) throw new PortError('NOT_FOUND', `${visitId} has no summary`);
    return pdf(visitId, ['Discharge summary', visit.summary ?? '']);
  }
}

function pdf(id: string, lines: string[]): DocumentFile {
  return {
    fileName: `${id}.pdf`,
    contentType: 'application/pdf',
    data: buildMockPdf(['Mock document: not a real patient', '', ...lines]),
  };
}
