import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import { isAdult, isBirthDate } from '../config/age.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { AccountService, POLICY_VERSIONS } from './account.service.js';
import { CurrentUser } from './auth.guard.js';
import { Public } from './public.decorator.js';
import { FromRequest, type RequestInfo } from './request-info.js';
import { SessionService, type SignedIn } from './session.service.js';

const tokenSchema = z.string().min(1).max(200);
const deviceSchema = z.object({
  /** A random ID the app creates when it is installed. */
  deviceId: z.string().min(8).max(128),
  deviceModel: z.string().trim().min(1).max(100),
  platform: z.enum(['ANDROID', 'IOS']),
});
const signInSchema = z.object({ verificationToken: tokenSchema, device: deviceSchema });
const registerSchema = signInSchema.extend({
  fullName: z.string().trim().min(1).max(100),
  /** Account holders are adults. A child is added to a parent's account, with their consent. */
  dateOfBirth: z.iso.date().refine((date) => isAdult(date) && isBirthDate(date)),
  gender: z.enum(['female', 'male', 'other']),
  branchId: z.string().min(1).max(50).optional(),
  acceptedTermsVersion: z.string().max(20).optional(),
  acceptedPrivacyVersion: z.string().max(20).optional(),
  acceptsPromotions: z.boolean().default(false),
});
const refreshSchema = z.object({ refreshToken: tokenSchema });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly accounts: AccountService,
    private readonly sessions: SessionService,
  ) {}

  /** The versions the consent screen must show and send back on registration. */
  @Public()
  @Get('policies')
  policies(): typeof POLICY_VERSIONS {
    return POLICY_VERSIONS;
  }

  @Public()
  @Post('register')
  register(
    @Body(new ZodBodyPipe(registerSchema)) body: z.infer<typeof registerSchema>,
    @FromRequest() info: RequestInfo,
  ) {
    return this.accounts.register(body, info);
  }

  @Public()
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  signIn(
    @Body(new ZodBodyPipe(signInSchema)) body: z.infer<typeof signInSchema>,
    @FromRequest() info: RequestInfo,
  ) {
    return this.accounts.signIn(body.verificationToken, body.device, info);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(new ZodBodyPipe(refreshSchema)) body: z.infer<typeof refreshSchema>,
    @FromRequest() info: RequestInfo,
  ) {
    return this.sessions.refresh(body.refreshToken, info);
  }

  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  signOut(@CurrentUser() user: SignedIn, @FromRequest() info: RequestInfo): Promise<void> {
    return this.sessions.signOut(user, info);
  }
}
