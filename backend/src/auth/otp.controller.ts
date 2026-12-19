import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CODE_TTL_SECONDS, OtpService, VERIFICATION_TTL_SECONDS } from './otp.service.js';
import { Public } from './public.decorator.js';

const requestSchema = z.object({
  /** Indian mobile numbers only. Codes sent abroad are costly and a common target for fraud. */
  mobile: z.string().regex(/^\+91[6-9]\d{9}$/),
  /** The other purposes need a signed-in patient, so they are not offered here. */
  purpose: z.enum(['sign-in', 'registration']),
});
const verifySchema = requestSchema.extend({ code: z.string().regex(/^\d{6}$/) });

@Public()
@Controller('auth/otp')
export class OtpController {
  constructor(private readonly otp: OtpService) {}

  /** Answers the same whether or not the number has an account, so accounts cannot be looked up. */
  @Post('request')
  @HttpCode(HttpStatus.ACCEPTED)
  async request(
    @Body(new ZodBodyPipe(requestSchema)) body: z.infer<typeof requestSchema>,
  ): Promise<{ expiresInSeconds: number }> {
    await this.otp.request(body.mobile, body.purpose);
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
