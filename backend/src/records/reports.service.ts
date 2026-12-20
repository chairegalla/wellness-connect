import { HttpStatus, Injectable } from '@nestjs/common';
import { stepUpRequired } from '../auth/step-up.service.js';
import { apiError } from '../config/api-error.js';
import { indianDate } from '../config/india-time.js';
import type { DocumentFile, IsoDateTime } from '../integrations/ports/common.js';
import { RecordsPort, type LabReport, type LabResult } from '../integrations/ports/records.port.js';
import {
  documentNotReady,
  newestFirst,
  RecordAccessService,
  type RecordOrigin,
  type Viewer,
} from './record-access.service.js';
import { ReportReleasePolicy, type ReportStatus } from './report-release.js';

export interface ReportSummary extends RecordOrigin {
  reportId: string;
  title: string;
  status: ReportStatus;
  collectedAt: IsoDateTime;
  /** When the results should be there. Null unless some are still to come. */
  expectedAt: IsoDateTime | null;
  reportedAt: IsoDateTime | null;
  canDownload: boolean;
  /** The app asks for the fingerprint or PIN before it opens this one. */
  needsUnlock: boolean;
}

export interface ReportDetails extends ReportSummary {
  results: {
    name: string;
    value: string;
    unit: string | null;
    referenceRange: string | null;
    flag: NonNullable<LabResult['flag']> | null;
  }[];
}

/** Lab and imaging reports, read from the hospital system each time. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly records: RecordsPort,
    private readonly access: RecordAccessService,
    private readonly policy: ReportReleasePolicy,
  ) {}

  async list(viewer: Viewer): Promise<ReportSummary[]> {
    const reports = await this.records.listReports(await this.access.patientId(viewer));
    const summaries = await this.summarize(reports);
    await this.access.log(viewer, 'report.listed');
    return summaries.sort(newestFirst(({ reportedAt, collectedAt }) => reportedAt ?? collectedAt));
  }

  async get(viewer: Viewer, reportId: string): Promise<ReportDetails> {
    const report = await this.access.requireOwn(viewer, this.records.getReport(reportId));
    this.requireStepUp(viewer, report);
    const [summary] = await this.summarize([report]);
    const results = this.policy.mayShowResults(report) ? report.results : [];
    await this.access.log(viewer, 'report.viewed', reportId);
    return {
      ...summary!,
      results: results.map(({ name, value, unit, referenceRange, flag }) => ({
        name,
        value,
        unit: unit ?? null,
        referenceRange: referenceRange ?? null,
        flag: flag ?? null,
      })),
    };
  }

  async download(viewer: Viewer, reportId: string): Promise<DocumentFile> {
    const report = await this.access.requireOwn(viewer, this.records.getReport(reportId));
    const status = this.policy.statusOf(report);
    if (status === 'awaiting-review' || status === 'collect-from-doctor') {
      throw apiError(
        HttpStatus.CONFLICT,
        'REPORT_NOT_RELEASED',
        'Your doctor will discuss this report with you.',
      );
    }
    if (status !== 'final') throw documentNotReady();
    this.requireStepUp(viewer, report);
    const file = await this.access.document(
      this.records.getReportPdf(reportId),
      `report-${indianDate(Date.parse(report.collectedAt))}.pdf`,
    );
    await this.access.log(viewer, 'report.downloaded', reportId);
    return file;
  }

  private requireStepUp({ isSteppedUp }: Viewer, report: LabReport): void {
    if (this.needsUnlock(report) && !isSteppedUp) throw stepUpRequired();
  }

  /** A sensitive report that was released after a doctor reviewed it. */
  private needsUnlock(report: LabReport): boolean {
    return this.policy.isSensitive(report) && this.policy.mayShowResults(report);
  }

  /** Never passes on the results or the category. */
  private async summarize(reports: LabReport[]): Promise<ReportSummary[]> {
    const withDoctor = reports.map((report) => ({ ...report, doctorId: report.orderedByDoctorId }));
    const originOf = await this.access.origins(withDoctor);
    return withDoctor.map((report) => {
      const { reportId, title, collectedAt, expectedAt, reportedAt } = report;
      const status = this.policy.statusOf(report);
      const isWaiting = status === 'pending' || status === 'partial';
      return {
        reportId,
        title,
        status,
        collectedAt,
        expectedAt: isWaiting ? (expectedAt ?? null) : null,
        reportedAt: reportedAt ?? null,
        canDownload: status === 'final',
        needsUnlock: this.needsUnlock(report),
        ...originOf(report),
      };
    });
  }
}
