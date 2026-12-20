import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import { indianMobileSchema, otpCodeSchema } from '../config/mobile.schema.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CODE_TTL_SECONDS, OtpService, VERIFICATION_TTL_SECONDS } from './otp.service.js';
import { Public } from './public.decorator.js';
import { FromPhone, type PhoneInfo } from './request-info.js';

const requestSchema = z.object({
  mobile: indianMobileSchema,
  /** The other purposes need a signed-in patient, so they are not offered here. */
  purpose: z.enum(['sign-in', 'registration']),
});
const verifySchema = requestSchema.extend({ code: otpCodeSchema });

@Public()
@Controller('auth/otp')
export class OtpController {
  constructor(private readonly otp: OtpService) {}

  /** Answers the same whether or not the number has an account, so accounts cannot be looked up. */
  @Post('request')
  @HttpCode(HttpStatus.ACCEPTED)
  async request(
    @Body(new ZodBodyPipe(requestSchema)) body: z.infer<typeof requestSchema>,
    @FromPhone() phone: PhoneInfo,
  ): Promise<{ expiresInSeconds: number }> {
    await this.otp.request(body.mobile, body.purpose, phone);
    return { expiresInSeconds: CODE_TTL_SECONDS };
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @Body(new ZodBodyPipe(verifySchema)) body: z.infer<typeof verifySchema>,
  ): Promise<{ verificationToken: string; expiresInSeconds: number }> {
    const verificationToken = await this.otp.verify(body.mobile, body.purpose, body.code);
    return { verificationToken, expiresInSeconds: VERIFICATION_TTL_SECONDS };
  }
}
