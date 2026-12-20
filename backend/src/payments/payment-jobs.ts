import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';

export const PAYMENT_QUEUE = 'payments';

/** `check` and `fulfil` take the ID of a payment attempt, and `refund` that of a refund. */
export type PaymentStep = 'check' | 'fulfil' | 'refund';

/** Starts the steps of a payment. What is still to be done is in the database, not in here. */
@Injectable()
export class PaymentJobs {
  private readonly logger = new Logger(PaymentJobs.name);

  constructor(@InjectQueue(PAYMENT_QUEUE) private readonly queue: Queue) {}

  /** Adds nothing while the same step is still waiting or running. */
  async add(step: PaymentStep, id: string): Promise<void> {
    await this.queue.add(step, { id }, { deduplication: { id: `${step}-${id}` } });
  }

  /** For news from the gateway, which a step that is already running may have missed. */
  async addNews(step: PaymentStep, id: string): Promise<void> {
    await this.queue.add(step, { id });
  }

  /** Without waiting for it: the sweep starts what is missed here. */
  addSoon(step: PaymentStep, id: string): void {
    this.add(step, id).catch((error: unknown) => {
      this.logger.error({ id, err: error }, `Could not queue the ${step} step of a payment`);
    });
  }
}
