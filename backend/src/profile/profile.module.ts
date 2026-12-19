import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AccountController } from './account.controller.js';
import { MobileChangeService } from './mobile-change.service.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

/** The patient's own details, mobile number and account deletion. */
@Module({
  imports: [AuthModule],
  controllers: [ProfileController, AccountController],
  providers: [ProfileService, MobileChangeService, AccountDeletionService],
})
export class ProfileModule {}
