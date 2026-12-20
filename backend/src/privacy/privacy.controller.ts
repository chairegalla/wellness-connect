import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { CODE_TTL_SECONDS } from '../auth/otp.service.js';
import { FromPhone, FromRequest, type RequestInfo, type PhoneInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { StepUp } from '../auth/step-up.guard.js';
import { otpCodeSchema } from '../config/mobile.schema.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { ConsentsService, type ConsentView } from './consents.service.js';
import { DataExportService, type DataExportView } from './data-export.service.js';

const promotionsSchema = z.object({ accepted: z.boolean() });
const downloadSchema = z.object({ code: otpCodeSchema });

/** What the patient agreed to, and the copy of their data they can ask for. */
@Controller('account')
export class PrivacyController {
  constructor(
    private readonly consents: ConsentsService,
    private readonly exports: DataExportService,
  ) {}

  @Get('consents')
  listConsents(@CurrentUser() user: SignedIn): Promise<ConsentView[]> {
    return this.consents.list(user.accountId);
  }

  @Put('consents/promotions')
  @HttpCode(HttpStatus.NO_CONTENT)
  setPromotions(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(promotionsSchema)) { accepted }: z.infer<typeof promotionsSchema>,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.consents.setPromotions(user.accountId, accepted, info);
  }

  /** For a consent about a family member. It ends the account's access to that person. */
  @Post('consents/:id/withdraw')
  @StepUp()
  @HttpCode(HttpStatus.NO_CONTENT)
  withdrawFamilyConsent(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.consents.withdrawFamilyConsent(user.accountId, id, info);
  }

  @Get('export')
  async currentExport(@CurrentUser() user: SignedIn): Promise<{ export: DataExportView | null }> {
    return { export: await this.exports.current(user.accountId) };
  }

  @Post('export')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestExport(
    @CurrentUser() user: SignedIn,
    @FromRequest() info: RequestInfo,
  ): Promise<{ export: DataExportView }> {
    return { export: await this.exports.request(user.accountId, info) };
  }

  @Post('export/:id/request-code')
  @StepUp()
  @HttpCode(HttpStatus.ACCEPTED)
  async requestCode(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @FromPhone() phone: PhoneInfo,
  ): Promise<{ expiresInSeconds: number }> {
    await this.exports.requestCode(user.accountId, id, phone);
    return { expiresInSeconds: CODE_TTL_SECONDS };
  }

  @Post('export/:id/download')
  @StepUp()
  @HttpCode(HttpStatus.OK)
  download(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodBodyPipe(downloadSchema)) { code }: z.infer<typeof downloadSchema>,
    @FromRequest() info: RequestInfo,
  ): Promise<{ url: string; expiresInSeconds: number }> {
    return this.exports.download(user.accountId, id, code, info);
  }
}
