import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { ADULTHOOD_QUEUE, AdulthoodService } from './adulthood.service.js';

const SWEEP_EVERY_MS = 60 * 60 * 1000;

/**
 * The hourly `sweep` finds family members who turned 18 and starts a `notice` for each, and an
 * `expire` for those who did not agree in time. It goes by the database, so no birthday is missed.
 */
@Processor(ADULTHOOD_QUEUE)
export class AdulthoodProcessor
  extends JobProcessor<{ linkId: string }>
  implements OnApplicationBootstrap
{
  constructor(
    @InjectQueue(ADULTHOOD_QUEUE) private readonly queue: Queue,
    private readonly adulthood: AdulthoodService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the turning-18 sweep');
      });
  }

  protected async run(job: Job<{ linkId: string }>): Promise<void> {
    if (job.name === 'sweep') await this.adulthood.sweep();
    else if (job.name === 'notice') await this.adulthood.announce(job.data.linkId);
    else if (job.name === 'expire') await this.adulthood.expire(job.data.linkId);
    else throw new Error(`Unknown job ${job.name}`);
  }
}
