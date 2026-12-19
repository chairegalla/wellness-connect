import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { AccountService, POLICY_VERSIONS } from './account.service.js';
import { CurrentUser } from './auth.guard.js';
import { Public } from './public.decorator.js';
import { SessionService, type RequestInfo, type SignedIn } from './session.service.js';

const ADULT_AGE = 18;
const OLDEST_AGE = 130;

/** The date `years` years ago in India, as an ISO date. */
function yearsAgo(years: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  return `${Number(today.slice(0, 4)) - years}${today.slice(4)}`;
}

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
  dateOfBirth: z.iso
    .date()
    .refine((date) => date <= yearsAgo(ADULT_AGE) && date >= yearsAgo(OLDEST_AGE)),
  gender: z.enum(['female', 'male', 'other']),
  branchId: z.string().min(1).max(50).optional(),
  acceptedTermsVersion: z.string().max(20).optional(),
  acceptedPrivacyVersion: z.string().max(20).optional(),
  acceptsPromotions: z.boolean().default(false),
});
const refreshSchema = z.object({ refreshToken: tokenSchema });

function infoFrom(request: Request): RequestInfo {
  const { id } = request as { id?: unknown };
  return { requestId: typeof id === 'string' ? id : undefined, ipAddress: request.ip };
}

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
    @Req() request: Request,
  ) {
    return this.accounts.register(body, infoFrom(request));
  }

  @Public()
  @Post('sign-in')
  @HttpCode(HttpStatus.OK)
  signIn(
    @Body(new ZodBodyPipe(signInSchema)) body: z.infer<typeof signInSchema>,
    @Req() request: Request,
  ) {
    return this.accounts.signIn(body.verificationToken, body.device, infoFrom(request));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(new ZodBodyPipe(refreshSchema)) body: z.infer<typeof refreshSchema>,
    @Req() request: Request,
  ) {
    return this.sessions.refresh(body.refreshToken, infoFrom(request));
  }

  @Post('sign-out')
  @HttpCode(HttpStatus.NO_CONTENT)
  signOut(@CurrentUser() user: SignedIn, @Req() request: Request): Promise<void> {
    return this.sessions.signOut(user, infoFrom(request));
  }
}
