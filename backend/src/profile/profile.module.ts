import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PharmacyModule } from '../pharmacy/pharmacy.module.js';
import { AccountDeletionProcessor, DELETION_QUEUE } from './account-deletion.processor.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AccountController } from './account.controller.js';
import { AccountErasureService } from './account-erasure.service.js';
import { DeletionSettlementService } from './deletion-settlement.service.js';
import { MobileChangeService } from './mobile-change.service.js';
import { ProfileErasureService } from './profile-erasure.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

/** The patient's own details, mobile number and account deletion. */
@Module({
  imports: [
    AuthModule,
    PaymentsModule,
    PharmacyModule,
    BullModule.registerQueue({ name: DELETION_QUEUE }),
  ],
  controllers: [ProfileController, AccountController],
  providers: [
    ProfileService,
    MobileChangeService,
    AccountDeletionService,
    AccountDeletionProcessor,
    DeletionSettlementService,
    AccountErasureService,
    ProfileErasureService,
  ],
  exports: [ProfileErasureService],
})
export class ProfileModule {}
