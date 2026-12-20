import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { HOLD_QUEUE, HoldService } from './hold.service.js';

const SWEEP_EVERY_MS = 5 * 60_000;

/**
 * Each hold has its own `release`, due when its time is up. The `sweep` goes by the database, so
 * no slot stays reserved if Redis loses a job.
 */
@Processor(HOLD_QUEUE)
export class HoldProcessor
  extends JobProcessor<{ holdId: string }>
  implements OnApplicationBootstrap
{
  constructor(
    @InjectQueue(HOLD_QUEUE) private readonly queue: Queue,
    private readonly holds: HoldService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the sweep of held slots');
      });
  }

  protected async run(job: Job<{ holdId: string }>): Promise<void> {
    if (job.name === 'release') await this.holds.release(job.data.holdId);
    else if (job.name === 'sweep') await this.holds.sweep();
    else throw new Error(`Unknown job ${job.name}`);
  }
}
