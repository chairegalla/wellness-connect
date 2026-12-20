import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { RecordsModule } from '../records/records.module.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { ClaimQueryService } from './claim-query.service.js';
import { ClaimsService } from './claims.service.js';
import { InsuranceDirectoryService } from './insurance-directory.service.js';
import { InsuranceController } from './insurance.controller.js';
import { INSURANCE_QUEUE, InsuranceProcessor } from './insurance.processor.js';
import { PoliciesService } from './policies.service.js';
import { PolicyExpiryService } from './policy-expiry.service.js';
import { PolicyNumberCipher } from './policy-number-cipher.js';
import { PolicyStatusService } from './policy-status.service.js';
import { PolicySubmissionService } from './policy-submission.service.js';

@Module({
  imports: [
    AuthModule,
    NotificationsModule,
    RecordsModule,
    UploadsModule,
    BullModule.registerQueue({ name: INSURANCE_QUEUE }),
  ],
  controllers: [InsuranceController],
  providers: [
    InsuranceDirectoryService,
    PoliciesService,
    PolicyNumberCipher,
    PolicyStatusService,
    PolicySubmissionService,
    PolicyExpiryService,
    ClaimsService,
    ClaimQueryService,
    InsuranceProcessor,
  ],
})
export class InsuranceModule {}
