import { Injectable } from '@nestjs/common';
import { listFromEnv } from '../config/env.js';
import type { LabReport, LabReportChange } from '../integrations/ports/records.port.js';

/**
 * Used unless SENSITIVE_REPORT_CATEGORIES is set: HIV tests, biopsies and cancer markers.
 * The hospital's own category names have to be confirmed (see docs/his-integration.md).
 */
const DEFAULT_CATEGORIES = ['hiv', 'histopathology', 'cytology', 'tumour-markers', 'tumor-markers'];

/** What the patient is told. The last two never come with results or a document. */
export type ReportStatus =
  | LabReport['status']
  /** A sensitive report that the ordering doctor has not released. */
  | 'awaiting-review'
  /** A sensitive report, and the hospital system cannot say whether it was released. */
  | 'collect-from-doctor';

/**
 * The only place that decides whether a patient may see the results of a report (design decision
 * 13). Whatever shows, sends or announces a report has to ask here first.
 */
@Injectable()
export class ReportReleasePolicy {
  private readonly sensitive = new Set(
    listFromEnv('SENSITIVE_REPORT_CATEGORIES', DEFAULT_CATEGORIES).map(normalize),
  );

  statusOf(report: LabReportChange): ReportStatus {
    const { status, releasedToPatient } = report;
    if (status === 'pending' || !this.isSensitive(report) || releasedToPatient === true) {
      return status;
    }
    return releasedToPatient === null ? 'collect-from-doctor' : 'awaiting-review';
  }

  mayShowResults(report: LabReportChange): boolean {
    const status = this.statusOf(report);
    return status === 'partial' || status === 'final';
  }

  /** A report without a category counts too: it could be anything. */
  isSensitive({ category }: LabReportChange): boolean {
    const name = normalize(category ?? '');
    return name === '' || this.sensitive.has(name);
  }

  /** When the patient could first see the whole report, or null if they cannot yet. */
  readySince(report: LabReportChange): Date | null {
    if (this.statusOf(report) !== 'final') return null;
    const { reportedAt, releasedAt, changedAt } = report;
    const times = [reportedAt ?? changedAt];
    if (this.isSensitive(report)) times.push(releasedAt ?? changedAt);
    return new Date(Math.max(...times.map((time) => Date.parse(time))));
  }
}

/** "Tumour Markers" and "tumour-markers" are the same category. */
function normalize(category: string): string {
  return category
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .join('-');
}
