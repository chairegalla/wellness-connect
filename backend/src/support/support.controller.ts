import { Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/auth.guard.js';
import type { SignedIn } from '../auth/session.service.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { ProblemReportsService } from './problem-reports.service.js';

/**
 * There is no free text on purpose: patients would write about their health in it, and a report may
 * not hold any health data. Being strict also refuses anything else a phone might send by mistake.
 */
const reportSchema = z.strictObject({
  id: z.uuid().toLowerCase(),
  topic: z.enum([
    'appointments',
    'records',
    'payments',
    'medicines',
    'insurance',
    'family',
    'sign-in',
    'other',
  ]),
  kind: z.enum(['does-not-work', 'wrong-information', 'hard-to-use', 'idea']),
  appVersion: z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/),
  deviceModel: z.string().trim().min(1).max(100),
  platform: z.enum(['ANDROID', 'IOS']),
});

@Controller('problem-reports')
export class SupportController {
  constructor(private readonly reports: ProblemReportsService) {}

  @Post()
  report(
    @CurrentUser() user: SignedIn,
    @Body(new ZodBodyPipe(reportSchema)) body: z.infer<typeof reportSchema>,
  ): Promise<{ reference: string }> {
    return this.reports.create(user.accountId, body);
  }
}
