import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { DoctorPageController } from './doctor-page.controller.js';
import { DoctorVisitsController } from './doctor-visits.controller.js';
import { DoctorVisitsService } from './doctor-visits.service.js';
import { PatientVisitsService } from './patient-visits.service.js';
import { VideoVisitsController } from './video-visits.controller.js';
import { VIDEO_QUEUE, VideoProcessor } from './video.processor.js';
import { VisitFollowService } from './visit-follow.service.js';
import { VisitRoomService } from './visit-room.service.js';

/** Video consultations, from their booking until the doctor's notes are saved. */
@Module({
  imports: [
    AuthModule,
    NotificationsModule,
    AppointmentsModule,
    BullModule.registerQueue({ name: VIDEO_QUEUE }),
  ],
  controllers: [VideoVisitsController, DoctorVisitsController, DoctorPageController],
  providers: [
    PatientVisitsService,
    DoctorVisitsService,
    VisitRoomService,
    VisitFollowService,
    VideoProcessor,
  ],
})
export class VideoModule {}
