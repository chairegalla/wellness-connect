import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { RetentionService } from './retention.service.js';

export const RETENTION_QUEUE = 'retention';
/** At night, when the app is hardly used. */
const NIGHTLY = { pattern: '30 2 * * *', tz: 'Asia/Kolkata' };

@Processor(RETENTION_QUEUE)
export class RetentionProcessor extends JobProcessor implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(RETENTION_QUEUE) private readonly queue: Queue,
    private readonly retention: RetentionService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('nightly', NIGHTLY, { name: 'nightly' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the deletion of old data');
      });
  }

  protected async run(): Promise<void> {
    await this.retention.run();
  }
}
