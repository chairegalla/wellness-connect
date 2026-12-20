import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { CODE_TTL_SECONDS } from '../auth/otp.service.js';
import { FromPhone, FromRequest, type RequestInfo, type PhoneInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { StepUp } from '../auth/step-up.guard.js';
import { indianMobileSchema, otpCodeSchema } from '../config/mobile.schema.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { AccountDeletionService, type DeletionSummary } from './account-deletion.service.js';
import { MobileChangeService } from './mobile-change.service.js';

const newMobileSchema = z.object({ mobile: indianMobileSchema });
const changeMobileSchema = newMobileSchema.extend({ code: otpCodeSchema });

@Controller('account')
export class AccountController {
  constructor(
    private readonly mobileChange: MobileChangeService,
    private readonly deletion: AccountDeletionService,
  ) {}

  @Post('mobile/request-code')
  @StepUp()
  @HttpCode(HttpStatus.ACCEPTED)
  async requestCode(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(newMobileSchema)) body: z.infer<typeof newMobileSchema>,
    @FromPhone() phone: PhoneInfo,
  ): Promise<{ expiresInSeconds: number }> {
    await this.mobileChange.requestCode(user.accountId, body.mobile, phone);
    return { expiresInSeconds: CODE_TTL_SECONDS };
  }

  @Post('mobile')
  @StepUp()
  @HttpCode(HttpStatus.NO_CONTENT)
  changeMobile(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(changeMobileSchema)) body: z.infer<typeof changeMobileSchema>,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.mobileChange.change(user.accountId, body.mobile, body.code, info);
  }

  @Get('deletion')
  deletionSummary(@CurrentUser() user: SignedIn): Promise<DeletionSummary> {
    return this.deletion.summary(user.accountId);
  }

  @Post('deletion')
  @StepUp()
  @HttpCode(HttpStatus.ACCEPTED)
  requestDeletion(
    @CurrentUser() user: SignedIn,
    @FromRequest() info: RequestInfo,
  ): Promise<{ erasedAfter: string }> {
    return this.deletion.request(user.accountId, info);
  }
}
