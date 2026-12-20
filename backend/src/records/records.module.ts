import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { BulkAccessService } from './bulk-access.service.js';
import { ClaimPackService } from './claim-pack.service.js';
import { PrescriptionsService } from './prescriptions.service.js';
import { RecordAccessService } from './record-access.service.js';
import { RecordsController } from './records.controller.js';
import { ReportAnnouncementService } from './report-announcement.service.js';
import { ReportReleasePolicy } from './report-release.js';
import { REPORT_QUEUE, ReportProcessor } from './report.processor.js';
import { ReportsService } from './reports.service.js';
import { VisitsService } from './visits.service.js';

@Module({
  imports: [AuthModule, NotificationsModule, BullModule.registerQueue({ name: REPORT_QUEUE })],
  controllers: [RecordsController],
  providers: [
    BulkAccessService,
    RecordAccessService,
    ReportReleasePolicy,
    ReportsService,
    PrescriptionsService,
    VisitsService,
    ClaimPackService,
    ReportAnnouncementService,
    ReportProcessor,
  ],
  exports: [RecordAccessService],
})
export class RecordsModule {}
