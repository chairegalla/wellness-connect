import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { CLEANUP_QUEUE, CleanupProcessor } from './cleanup.processor.js';
import { InboxService } from './inbox.service.js';
import { NotificationService } from './notification.service.js';
import { NotificationsController } from './notifications.controller.js';

@Module({
  imports: [BullModule.registerQueue({ name: CLEANUP_QUEUE })],
  controllers: [NotificationsController],
  providers: [NotificationService, InboxService, CleanupProcessor],
  exports: [NotificationService],
})
export class NotificationsModule {}
