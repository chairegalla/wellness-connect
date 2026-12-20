import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { DAY_MS } from '../config/india-time.js';
import { JobProcessor } from '../jobs/job-processor.js';
import { InboxService } from './inbox.service.js';

export const CLEANUP_QUEUE = 'notification-cleanup';

/** Deletes inbox entries after 90 days. */
@Processor(CLEANUP_QUEUE)
export class CleanupProcessor extends JobProcessor implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(CLEANUP_QUEUE) private readonly queue: Queue,
    private readonly inbox: InboxService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('sweep', { every: DAY_MS }, { name: 'sweep' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the inbox cleanup');
      });
  }

  protected async run(job: Job): Promise<void> {
    if (job.name !== 'sweep') throw new Error(`Unknown job ${job.name}`);
    await this.inbox.deleteOld();
  }
}
