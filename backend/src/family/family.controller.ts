import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { CODE_TTL_SECONDS } from '../auth/otp.service.js';
import { FromPhone, FromRequest, type RequestInfo, type PhoneInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { StepUp } from '../auth/step-up.guard.js';
import { isBirthDate } from '../config/age.js';
import { indianMobileSchema, otpCodeSchema } from '../config/mobile.schema.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { AdultConsentService } from './adult-consent.service.js';
import { FamilyRequestService } from './family-request.service.js';
import { FamilyService, type Family } from './family.service.js';
import { MemberAccessService, type AccountAccess } from './member-access.service.js';

const newMemberSchema = z.object({
  fullName: z.string().trim().regex(/\p{L}/u).max(100),
  dateOfBirth: z.iso.date().refine(isBirthDate),
  gender: z.enum(['female', 'male', 'other']),
  relationship: z.enum(['spouse', 'child', 'parent', 'sibling', 'other']),
  mobile: indianMobileSchema.optional(),
  branchId: z.string().min(1).max(50).optional(),
  guardianConsentVersion: z.string().max(20).optional(),
});
const approveSchema = z.object({ code: otpCodeSchema.optional() });
const adultCodeSchema = z.object({ mobile: indianMobileSchema.optional() });
const adultConsentSchema = z.object({ code: otpCodeSchema });

/** The account holder's family members. Adding one needs approval by code, see `docs/auth.md`. */
@Controller('family')
export class FamilyController {
  constructor(
    private readonly family: FamilyService,
    private readonly requests: FamilyRequestService,
    private readonly adults: AdultConsentService,
    private readonly access: MemberAccessService,
  ) {}

  @Get()
  list(@CurrentUser() user: SignedIn): Promise<Family> {
    return this.family.list(user.accountId);
  }

  @Post('requests')
  @StepUp()
  start(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(newMemberSchema)) body: z.infer<typeof newMemberSchema>,
  ) {
    return this.requests.start(user.accountId, body);
  }

  @Post('requests/:id/send-code')
  @HttpCode(HttpStatus.ACCEPTED)
  async sendCode(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @FromPhone() phone: PhoneInfo,
  ): Promise<{ expiresInSeconds: number }> {
    await this.requests.sendCode(user.accountId, id, phone);
    return { expiresInSeconds: CODE_TTL_SECONDS };
  }

  @Post('requests/:id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodBodyPipe(approveSchema)) { code }: z.infer<typeof approveSchema>,
    @FromRequest() info: RequestInfo,
  ) {
    return this.requests.approve(user.accountId, id, code, info);
  }

  /** Asks a member who turned 18 to agree. The number is needed if the app does not know it. */
  @Post(':profileId/adult-consent/send-code')
  @HttpCode(HttpStatus.ACCEPTED)
  sendAdultCode(
    @CurrentUser() user: SignedIn,
    @Param('profileId', uuidPipe) profileId: string,
    @Body(new ZodBodyPipe(adultCodeSchema)) { mobile }: z.infer<typeof adultCodeSchema>,
    @FromRequest() info: RequestInfo,
    @FromPhone() phone: PhoneInfo,
  ) {
    return this.adults.sendCode(user.accountId, profileId, mobile, info, phone);
  }

  @Post(':profileId/adult-consent')
  @HttpCode(HttpStatus.NO_CONTENT)
  approveAdult(
    @CurrentUser() user: SignedIn,
    @Param('profileId', uuidPipe) profileId: string,
    @Body(new ZodBodyPipe(adultConsentSchema)) { code }: z.infer<typeof adultConsentSchema>,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.adults.approve(user.accountId, profileId, code, info);
  }

  /** Which other accounts can see the patient's own data. */
  @Get('access')
  listAccess(@CurrentUser() user: SignedIn): Promise<AccountAccess[]> {
    return this.access.list(user.accountId);
  }

  @Delete('access/:id')
  @StepUp()
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeAccess(
    @CurrentUser() user: SignedIn,
    @Param('id', uuidPipe) id: string,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.access.revoke(user.accountId, id, info);
  }

  @Delete(':profileId')
  @StepUp()
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: SignedIn,
    @Param('profileId', uuidPipe) profileId: string,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.family.remove(user.accountId, profileId, info);
  }
}
