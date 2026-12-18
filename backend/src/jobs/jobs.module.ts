import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import type { DefaultJobOptions } from 'bullmq';
import { requireEnv } from '../config/env.js';
import { redisOptions } from '../redis/redis-options.js';

const DAY_SECONDS = 24 * 60 * 60;

export const DEFAULT_JOB_OPTIONS: DefaultJobOptions = {
  // Retries after about 5, 10, 20 and 40 seconds.
  attempts: 5,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: DAY_SECONDS, count: 1_000 },
  // Kept longer so that failures can be looked into.
  removeOnFail: { age: 7 * DAY_SECONDS },
  stackTraceLimit: 0,
};

/**
 * The Redis connection and retry rules shared by every job queue (design decision 9). A feature
 * adds a queue with `BullModule.registerQueue({ name })` and handles it with a `JobProcessor`.
 */
@Module({
  imports: [
    BullModule.forRootAsync({
      useFactory: () => ({
        connection: redisOptions(requireEnv('REDIS_URL')),
        prefix: 'wellness',
        defaultJobOptions: DEFAULT_JOB_OPTIONS,
      }),
    }),
  ],
})
export class JobsModule {}
