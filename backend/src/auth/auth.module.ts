import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AccountService } from './account.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { DeniedAccessInterceptor } from './denied-access.interceptor.js';
import { DeniedAccessService } from './denied-access.service.js';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';
import { HospitalRecordService } from './hospital-record.service.js';
import { OtpController } from './otp.controller.js';
import { OtpLimiter } from './otp-limiter.js';
import { OtpService } from './otp.service.js';
import { SessionAlertProcessor } from './session-alert.processor.js';
import { SESSION_ALERT_QUEUE, SessionAlertService } from './session-alert.service.js';
import { SessionService } from './session.service.js';
import { StepUpController } from './step-up.controller.js';
import { StepUpService } from './step-up.service.js';
import { TokenService } from './token.service.js';

/**
 * Sign-in, registration and sessions. Its guard covers the whole API, so a new route needs a
 * signed-in patient unless it is marked `@Public()`.
 */
@Module({
  imports: [NotificationsModule, BullModule.registerQueue({ name: SESSION_ALERT_QUEUE })],
  controllers: [OtpController, AuthController, DevicesController, StepUpController],
  providers: [
    TokenService,
    OtpLimiter,
    OtpService,
    SessionService,
    SessionAlertService,
    SessionAlertProcessor,
    DevicesService,
    StepUpService,
    AccountService,
    HospitalRecordService,
    DeniedAccessService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: DeniedAccessInterceptor },
  ],
  exports: [DeniedAccessService, OtpService, SessionService, HospitalRecordService],
})
export class AuthModule {}
