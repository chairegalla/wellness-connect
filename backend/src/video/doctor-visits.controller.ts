import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../auth/public.decorator.js';
import { NoStoreInterceptor } from '../config/no-store.interceptor.js';
import { uuidPipe } from '../config/uuid.pipe.js';
import { ZodBodyPipe } from '../config/zod-body.pipe.js';
import { DoctorVisitsService } from './doctor-visits.service.js';

const KEY_HEADER = 'x-doctor-key';
const DAY_PARTS = ['morning', 'afternoon', 'evening', 'night'] as const;
const text = (max: number) => z.string().trim().min(1).max(max);

const medicineSchema = z.strictObject({
  medicineName: text(200),
  ingredients: z.array(text(200)).max(20).default([]),
  dose: text(100),
  frequency: text(100),
  timing: z.array(z.enum(DAY_PARTS)).max(DAY_PARTS.length).default([]),
  durationDays: z.int().min(1).max(365).optional(),
  instructions: text(500).optional(),
  refillable: z.boolean().default(false),
});
const outcomeSchema = z.strictObject({
  summary: text(5_000),
  medicines: z.array(medicineSchema).max(30).default([]),
});

/** For the doctor's web page. The key in the link takes the place of signing in. */
@Controller('doctor-visits/:visitId')
@Public()
@UseInterceptors(NoStoreInterceptor)
export class DoctorVisitsController {
  constructor(private readonly visits: DoctorVisitsService) {}

  @Get()
  get(@Param('visitId', uuidPipe) visitId: string, @Headers(KEY_HEADER) key = '') {
    return this.visits.get({ visitId, key });
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  join(@Param('visitId', uuidPipe) visitId: string, @Headers(KEY_HEADER) key = '') {
    return this.visits.join({ visitId, key });
  }

  @Post('identity')
  @HttpCode(HttpStatus.OK)
  confirmIdentity(@Param('visitId', uuidPipe) visitId: string, @Headers(KEY_HEADER) key = '') {
    return this.visits.confirmIdentity({ visitId, key });
  }

  @Post('outcome')
  @HttpCode(HttpStatus.OK)
  saveOutcome(
    @Param('visitId', uuidPipe) visitId: string,
    @Body(new ZodBodyPipe(outcomeSchema)) outcome: z.output<typeof outcomeSchema>,
    @Headers(KEY_HEADER) key = '',
  ) {
    return this.visits.saveOutcome({ visitId, key }, outcome);
  }
}
