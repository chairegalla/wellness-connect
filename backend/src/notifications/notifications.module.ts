import { Module } from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import { ProfileNotificationService } from './profile-notification.service.js';

@Module({
  providers: [NotificationService, ProfileNotificationService],
  exports: [NotificationService, ProfileNotificationService],
})
export class NotificationsModule {}
