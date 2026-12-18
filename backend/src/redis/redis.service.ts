import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { requireEnv } from '../config/env.js';
import { redisOptions } from './redis-options.js';

/** The Redis client for short-lived data. Job queues keep their own connections. */
@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  constructor() {
    super({
      ...redisOptions(requireEnv('REDIS_URL')),
      keyPrefix: 'wellness:',
      // Fail a request soon when Redis is down, instead of keeping the patient waiting.
      maxRetriesPerRequest: 2,
    });
    const logger = new Logger(RedisService.name);
    this.on('error', (error) => logger.error({ err: error }, 'Redis connection error'));
  }

  onModuleDestroy(): void {
    this.disconnect();
  }
}
