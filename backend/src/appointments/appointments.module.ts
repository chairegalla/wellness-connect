import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { AppointmentListService } from './appointment-list.service.js';
import { AlternativeService } from './alternative.service.js';
import { AppointmentsController } from './appointments.controller.js';
import { BookingService } from './booking.service.js';
import { ChangeProcessor } from './change.processor.js';
import { CHANGE_QUEUE, ChangeService } from './change.service.js';
import { HoldProcessor } from './hold.processor.js';
import { HOLD_QUEUE, HoldService } from './hold.service.js';
import { HospitalChangeService } from './hospital-change.service.js';
import { LimitService } from './limit.service.js';
import { NoShowService } from './no-show.service.js';
import { NoticeService } from './notice.service.js';
import { ReminderService } from './reminder.service.js';
import { SlotService } from './slot.service.js';
import { VideoAttendanceService } from './video-attendance.service.js';

@Module({
  imports: [
    AuthModule,
    PaymentsModule,
    NotificationsModule,
    BullModule.registerQueue({ name: HOLD_QUEUE }, { name: CHANGE_QUEUE }),
  ],
  controllers: [AppointmentsController],
  providers: [
    AppointmentListService,
    SlotService,
    BookingService,
    HoldService,
    HoldProcessor,
    ChangeService,
    ChangeProcessor,
    LimitService,
    NoticeService,
    ReminderService,
    NoShowService,
    VideoAttendanceService,
    HospitalChangeService,
    AlternativeService,
  ],
  exports: [HoldService, ChangeService, NoShowService, NoticeService, VideoAttendanceService],
})
export class AppointmentsModule {}
