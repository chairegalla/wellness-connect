import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { OrderDeskService } from './order-desk.service.js';
import { OrderSyncService } from './order-sync.service.js';
import { OrderTimeoutService } from './order-timeout.service.js';
import { PHARMACY_QUEUE } from './pharmacy-jobs.js';
import { PrescriptionUploadService } from './prescription-upload.service.js';

const MINUTE_MS = 60_000;
/** How often the jobs run that go by the database or the pharmacy, by name. */
const EVERY_MS = {
  sync: MINUTE_MS,
  timeouts: MINUTE_MS,
  sweep: MINUTE_MS,
  uploads: 60 * MINUTE_MS,
};

/**
 * `advance` does what is to be done for one order, and `sweep` starts those that were missed.
 * `sync` follows the changes at the pharmacy, `timeouts` ends what was not answered, and `uploads`
 * deletes prescriptions that no order has used. They also run while the pharmacy is turned off in
 * the app, because patients have paid for the orders that are still open.
 */
@Processor(PHARMACY_QUEUE)
export class PharmacyProcessor
  extends JobProcessor<{ orderId: string }>
  implements OnApplicationBootstrap
{
  constructor(
    @InjectQueue(PHARMACY_QUEUE) private readonly queue: Queue,
    private readonly desk: OrderDeskService,
    private readonly news: OrderSyncService,
    private readonly timeouts: OrderTimeoutService,
    private readonly uploads: PrescriptionUploadService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    for (const [name, every] of Object.entries(EVERY_MS)) {
      // One try each: the next run does the same work.
      const job = { name, opts: { attempts: 1 } };
      // Not awaited: without Redis the API must still start.
      this.queue.upsertJobScheduler(name, { every }, job).catch((error: unknown) => {
        this.logger.error({ err: error, job: name }, 'Could not schedule a pharmacy job');
      });
    }
  }

  protected async run({ name, data }: Job<{ orderId: string }>): Promise<void> {
    if (name === 'advance') await this.desk.advance(data.orderId);
    else if (name === 'sweep') await this.desk.sweep();
    else if (name === 'sync') await this.news.sync();
    else if (name === 'timeouts') await this.timeouts.endOverdue();
    else if (name === 'uploads') await this.uploads.deleteUnused();
    else throw new Error(`Unknown job ${name}`);
  }
}
