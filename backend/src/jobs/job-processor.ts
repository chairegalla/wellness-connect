import { OnWorkerEvent, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { redactText } from '../logging/redact.js';

/**
 * Put IDs in a job, never personal or health data: jobs wait in Redis and are kept for days.
 * The processor reads what it needs from the database or the hospital system when it runs.
 */
export type JobData = Record<string, string | number | boolean>;

/**
 * Base class for job processors: logs each run and lets BullMQ retry failures. A job can run more
 * than once, so `run` must be safe to repeat.
 */
export abstract class JobProcessor<T extends JobData = JobData> extends WorkerHost {
  protected readonly logger = new Logger(this.constructor.name);

  protected abstract run(job: Job<T>): Promise<void>;

  async process(job: Job<T>): Promise<void> {
    const startedAt = Date.now();
    const details = { queue: job.queueName, job: job.name, jobId: job.id };
    const attempt = job.attemptsMade + 1;
    try {
      await this.run(job);
      this.logger.log({ ...details, attempt, ms: Date.now() - startedAt }, 'Job completed');
    } catch (error) {
      // BullMQ stores the message in Redis, so it is cleaned as well as the log.
      if (error instanceof Error) error.message = redactText(error.message);
      this.logger.error(
        { ...details, attempt, maxAttempts: job.opts.attempts, err: error },
        'Job failed',
      );
      throw error;
    }
  }

  /** Connection problems. BullMQ reconnects by itself. */
  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.error({ err: error }, 'Job worker error');
  }
}
