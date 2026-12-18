import { Module } from '@nestjs/common';
import { OtpController } from './otp.controller.js';
import { OtpService } from './otp.service.js';

/** Sign-in and registration. Needs the global Redis and integrations modules. */
@Module({ controllers: [OtpController], providers: [OtpService] })
export class AuthModule {}
