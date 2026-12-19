import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdultConsentService } from './adult-consent.service.js';
import { AdulthoodProcessor } from './adulthood.processor.js';
import { ADULTHOOD_QUEUE, AdulthoodService } from './adulthood.service.js';
import { FamilyRequestService } from './family-request.service.js';
import { FamilyController } from './family.controller.js';
import { FamilyService } from './family.service.js';
import { MemberAccessService } from './member-access.service.js';

@Module({
  imports: [AuthModule, NotificationsModule, BullModule.registerQueue({ name: ADULTHOOD_QUEUE })],
  controllers: [FamilyController],
  providers: [
    FamilyService,
    FamilyRequestService,
    MemberAccessService,
    AdultConsentService,
    AdulthoodService,
    AdulthoodProcessor,
  ],
  exports: [FamilyService],
})
export class FamilyModule {}
