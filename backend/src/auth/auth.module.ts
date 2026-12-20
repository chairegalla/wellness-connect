import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AccountService } from './account.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { DeniedAccessInterceptor } from './denied-access.interceptor.js';
import { DeniedAccessService } from './denied-access.service.js';
import { HospitalRecordService } from './hospital-record.service.js';
import { OtpController } from './otp.controller.js';
import { OtpService } from './otp.service.js';
import { SessionService } from './session.service.js';

/**
 * Sign-in, registration and sessions. Its guard covers the whole API, so a new route needs a
 * signed-in patient unless it is marked `@Public()`.
 */
@Module({
  controllers: [OtpController, AuthController],
  providers: [
    OtpService,
    SessionService,
    AccountService,
    HospitalRecordService,
    DeniedAccessService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: DeniedAccessInterceptor },
  ],
  exports: [DeniedAccessService, OtpService, SessionService, HospitalRecordService],
})
export class AuthModule {}
