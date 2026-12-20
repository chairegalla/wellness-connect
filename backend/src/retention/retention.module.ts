import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ProfileModule } from '../profile/profile.module.js';
import { RETENTION_QUEUE, RetentionProcessor } from './retention.processor.js';
import { RetentionService } from './retention.service.js';

/** Deletes old data every night. */
@Module({
  imports: [ProfileModule, BullModule.registerQueue({ name: RETENTION_QUEUE })],
  providers: [RetentionService, RetentionProcessor],
})
export class RetentionModule {}
