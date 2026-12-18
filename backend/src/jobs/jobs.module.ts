import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import type { DefaultJobOptions, RedisOptions } from 'bullmq';
import { requireEnv } from '../config/env.js';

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

export function redisOptions(redisUrl: string): RedisOptions {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: decodeURIComponent(url.username) || undefined,
    password: decodeURIComponent(url.password) || undefined,
    db: Number(url.pathname.slice(1) || 0),
    tls: url.protocol === 'rediss:' ? {} : undefined,
  };
}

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
