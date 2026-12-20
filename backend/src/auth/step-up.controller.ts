import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { z } from 'zod';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { CurrentUser } from './auth.guard.js';
import { FromRequest, type RequestInfo } from './request-info.js';
import type { SignedIn } from './session.service.js';
import { STEP_UP_SECONDS, StepUpService } from './step-up.service.js';

const pin = z.string().regex(/^\d{4}$/);
const key = z.string().min(32).max(200);
const setUpSchema = z.strictObject({ pin, key });
const confirmSchema = z.union([z.strictObject({ pin }), z.strictObject({ key })]);

@Controller('auth/step-up')
export class StepUpController {
  constructor(private readonly stepUp: StepUpService) {}

  @Post('setup')
  @HttpCode(HttpStatus.NO_CONTENT)
  setUp(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(setUpSchema)) body: z.infer<typeof setUpSchema>,
  ): Promise<void> {
    return this.stepUp.setUp(user, body.pin, body.key);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  async confirm(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(confirmSchema)) body: z.infer<typeof confirmSchema>,
    @FromRequest() info: RequestInfo,
  ) {
    const token = await ('pin' in body
      ? this.stepUp.confirmPin(user, body.pin, info)
      : this.stepUp.confirmKey(user, body.key));
    return { token, expiresInSeconds: STEP_UP_SECONDS };
  }
}
