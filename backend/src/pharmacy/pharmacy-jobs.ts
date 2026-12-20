import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';

export const PHARMACY_QUEUE = 'pharmacy';

/** Starts what is to be done for an order. What that is stands in the database, not in here. */
@Injectable()
export class PharmacyJobs {
  private readonly logger = new Logger(PharmacyJobs.name);

  constructor(@InjectQueue(PHARMACY_QUEUE) private readonly queue: Queue) {}

  /** Adds nothing while the same is still waiting or running. */
  async add(orderId: string): Promise<void> {
    await this.queue.add('advance', { orderId }, { deduplication: { id: `advance-${orderId}` } });
  }

  /** Without waiting for it: the sweep starts what is missed here. */
  addSoon(orderId: string): void {
    this.add(orderId).catch((error: unknown) => {
      this.logger.error({ orderId, err: error }, 'Could not queue the next step of an order');
    });
  }
}
