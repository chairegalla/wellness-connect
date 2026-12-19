import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { FamilyModule } from '../family/family.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ConsentsService } from './consents.service.js';
import { DataExportProcessor } from './data-export.processor.js';
import { DataExportService, EXPORT_QUEUE } from './data-export.service.js';
import { ExportContentService } from './export-content.service.js';
import { PrivacyController } from './privacy.controller.js';

/** Consents and data exports. Deleting an account is in the profile module. */
@Module({
  imports: [
    AuthModule,
    FamilyModule,
    NotificationsModule,
    BullModule.registerQueue({ name: EXPORT_QUEUE }),
  ],
  controllers: [PrivacyController],
  providers: [ConsentsService, DataExportService, DataExportProcessor, ExportContentService],
})
export class PrivacyModule {}
