import { Injectable } from '@nestjs/common';
import { indianDate } from '../config/india-time.js';
import type { DocumentFile, IsoDateTime } from '../integrations/ports/common.js';
import { RecordsPort, type Visit } from '../integrations/ports/records.port.js';
import {
  documentNotReady,
  newestFirst,
  RecordAccessService,
  type RecordOrigin,
  type Viewer,
} from './record-access.service.js';

export interface VisitSummary
  extends Pick<Visit, 'visitId' | 'type' | 'startedAt' | 'hasDischargeSummary'>, RecordOrigin {
  /** Null while the patient is still admitted. */
  endedAt: IsoDateTime | null;
}

export interface VisitDetails extends VisitSummary {
  summary: string | null;
}

/** Outpatient visits, video consultations and admissions at every branch. */
@Injectable()
export class VisitsService {
  constructor(
    private readonly records: RecordsPort,
    private readonly access: RecordAccessService,
  ) {}

  async list(viewer: Viewer): Promise<VisitSummary[]> {
    const found = await this.records.listVisits(await this.access.patientId(viewer));
    const summaries = await this.summarize(found);
    await this.access.log(viewer, 'visit.listed');
    return summaries.sort(newestFirst(({ startedAt }) => startedAt));
  }

  async get(viewer: Viewer, visitId: string): Promise<VisitDetails> {
    const visit = await this.access.requireOwn(viewer, this.records.getVisit(visitId));
    const [summary] = await this.summarize([visit]);
    await this.access.log(viewer, 'visit.viewed', visitId);
    return { ...summary!, summary: visit.summary ?? null };
  }

  async downloadDischargeSummary(viewer: Viewer, visitId: string): Promise<DocumentFile> {
    const visit = await this.access.requireOwn(viewer, this.records.getVisit(visitId));
    if (!visit.hasDischargeSummary) throw documentNotReady();
    const file = await this.access.document(
      this.records.getDischargeSummaryPdf(visitId),
      `discharge-summary-${indianDate(Date.parse(visit.endedAt ?? visit.startedAt))}.pdf`,
    );
    await this.access.log(viewer, 'discharge_summary.downloaded', visitId);
    return file;
  }

  private async summarize(visits: Visit[]): Promise<VisitSummary[]> {
    const originOf = await this.access.origins(visits);
    return visits.map((visit) => ({
      visitId: visit.visitId,
      type: visit.type,
      startedAt: visit.startedAt,
      endedAt: visit.endedAt ?? null,
      hasDischargeSummary: visit.hasDischargeSummary,
      ...originOf(visit),
    }));
  }
}
