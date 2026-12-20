import { Controller, Get, Param, StreamableFile, UseInterceptors } from '@nestjs/common';
import { ProfileScoped } from '../auth/profile-access.guard.js';
import { NoStoreInterceptor } from '../config/no-store.interceptor.js';
import type { DocumentFile } from '../integrations/ports/common.js';
import { ClaimPackService } from './claim-pack.service.js';
import { PrescriptionsService } from './prescriptions.service.js';
import { CurrentViewer, type Viewer } from './record-access.service.js';
import { ReportsService } from './reports.service.js';
import { VisitsService } from './visits.service.js';

/** The medical records of the patient or family member the request is about. */
@Controller()
@ProfileScoped()
@UseInterceptors(NoStoreInterceptor)
export class RecordsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly prescriptions: PrescriptionsService,
    private readonly visits: VisitsService,
    private readonly claimPacks: ClaimPackService,
  ) {}

  @Get('reports')
  listReports(@CurrentViewer() viewer: Viewer) {
    return this.reports.list(viewer);
  }

  @Get('reports/:reportId')
  getReport(@CurrentViewer() viewer: Viewer, @Param('reportId') reportId: string) {
    return this.reports.get(viewer, reportId);
  }

  @Get('reports/:reportId/pdf')
  async downloadReport(@CurrentViewer() viewer: Viewer, @Param('reportId') reportId: string) {
    return attachment(await this.reports.download(viewer, reportId));
  }

  @Get('prescriptions')
  listPrescriptions(@CurrentViewer() viewer: Viewer) {
    return this.prescriptions.list(viewer);
  }

  @Get('prescriptions/:prescriptionId')
  getPrescription(@CurrentViewer() viewer: Viewer, @Param('prescriptionId') id: string) {
    return this.prescriptions.get(viewer, id);
  }

  @Get('prescriptions/:prescriptionId/pdf')
  async downloadPrescription(@CurrentViewer() viewer: Viewer, @Param('prescriptionId') id: string) {
    return attachment(await this.prescriptions.download(viewer, id));
  }

  @Get('visits')
  listVisits(@CurrentViewer() viewer: Viewer) {
    return this.visits.list(viewer);
  }

  @Get('visits/:visitId')
  getVisit(@CurrentViewer() viewer: Viewer, @Param('visitId') visitId: string) {
    return this.visits.get(viewer, visitId);
  }

  @Get('visits/:visitId/discharge-summary')
  async downloadDischargeSummary(
    @CurrentViewer() viewer: Viewer,
    @Param('visitId') visitId: string,
  ) {
    return attachment(await this.visits.downloadDischargeSummary(viewer, visitId));
  }

  @Get('visits/:visitId/claim-documents')
  async downloadClaimPack(@CurrentViewer() viewer: Viewer, @Param('visitId') visitId: string) {
    return attachment(await this.claimPacks.download(viewer, visitId));
  }
}

function attachment({ fileName, contentType, data }: DocumentFile): StreamableFile {
  return new StreamableFile(data, {
    type: contentType,
    disposition: `attachment; filename="${fileName}"`,
    length: data.byteLength,
  });
}
