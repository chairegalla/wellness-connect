import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import { CODE_TTL_SECONDS } from '../auth/otp.service.js';
import { FromRequest, type RequestInfo } from '../auth/request-info.js';
import type { SignedIn } from '../auth/session.service.js';
import { isBirthDate } from '../config/age.js';
import { indianMobileSchema, otpCodeSchema } from '../config/mobile.schema.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { FamilyRequestService } from './family-request.service.js';
import { FamilyService, type Family } from './family.service.js';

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

/** The account holder's family members. Adding one needs approval by code, see `docs/auth.md`. */
@Controller('family')
export class FamilyController {
  constructor(
    private readonly family: FamilyService,
    private readonly requests: FamilyRequestService,
  ) {}

  @Get()
  list(@CurrentUser() user: SignedIn): Promise<Family> {
    return this.family.list(user.accountId);
  }

  // Task 15.4 adds the fresh biometric or PIN check that this needs.
  @Post('requests')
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
  ): Promise<{ expiresInSeconds: number }> {
    await this.requests.sendCode(user.accountId, id);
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

  @Delete(':profileId')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: SignedIn,
    @Param('profileId', uuidPipe) profileId: string,
    @FromRequest() info: RequestInfo,
  ): Promise<void> {
    return this.family.remove(user.accountId, profileId, info);
  }
}
