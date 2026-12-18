import { Injectable } from '@nestjs/common';
import { PortError, type DocumentFile } from '../ports/common.js';
import {
  RecordsPort,
  type LabReport,
  type Prescription,
  type Visit,
} from '../ports/records.port.js';
import { buildPrescriptions, buildReports, buildVisits, mapById } from './fixtures/index.js';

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

  async getReportPdf(reportId: string): Promise<DocumentFile> {
    const report = this.reports.get(reportId);
    if (!report) throw new PortError('NOT_FOUND', `Report ${reportId} not found`);
    return {
      fileName: `${reportId}.pdf`,
      contentType: 'application/pdf',
      data: new TextEncoder().encode(`%PDF-1.4\n% Mock report: ${report.title}\n`),
    };
  }

  async listPrescriptions(patientId: string): Promise<Prescription[]> {
    return [...this.prescriptions.values()].filter((item) => item.patientId === patientId);
  }

  async getPrescription(prescriptionId: string): Promise<Prescription | null> {
    return this.prescriptions.get(prescriptionId) ?? null;
  }

  async listVisits(patientId: string): Promise<Visit[]> {
    return [...this.visits.values()].filter((visit) => visit.patientId === patientId);
  }
}
