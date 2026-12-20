import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { JobProcessor } from '../jobs/job-processor.js';
import { DepositService } from './deposit.service.js';
import { PAYMENT_QUEUE, PaymentJobs } from './payment-jobs.js';
import { RefundStatusService } from './refund-status.service.js';
import { SettlementService } from './settlement.service.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** How often the jobs run that go by the database, by name. */
const EVERY_MS = { sweep: MINUTE_MS, recheck: HOUR_MS, deposits: 5 * MINUTE_MS };
/** Long enough for the webhook, or a step that is still running, to have done it. */
const PENDING_AFTER_MS = 2 * MINUTE_MS;
const UNFINISHED_AFTER_MS = MINUTE_MS;
/** Banks can still confirm a payment days after it seemed to have failed. */
const LATE_MONEY_MS = 3 * 24 * HOUR_MS;

/**
 * The steps of a payment (see `SettlementService`), and the reconciliation with the gateway. Every
 * minute the `sweep` looks for payments that no webhook has settled, and for paid ones that have
 * not been used yet. The hourly `recheck` looks for late money and for news about refunds.
 * `deposits` looks for advance deposits that the hospital has asked for.
 */
@Processor(PAYMENT_QUEUE)
export class PaymentProcessor
  extends JobProcessor<{ id: string }>
  implements OnApplicationBootstrap
{
  constructor(
    @InjectQueue(PAYMENT_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly settlement: SettlementService,
    private readonly refunds: RefundStatusService,
    private readonly deposits: DepositService,
    private readonly jobs: PaymentJobs,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    for (const [name, every] of Object.entries(EVERY_MS)) {
      // Not awaited: without Redis the API must still start.
      this.queue.upsertJobScheduler(name, { every }, { name }).catch((error: unknown) => {
        this.logger.error({ err: error }, `Could not schedule the payment ${name}`);
      });
    }
  }

  protected async run({ name, data }: Job<{ id: string }>): Promise<void> {
    if (name === 'check') await this.settlement.check(data.id);
    else if (name === 'fulfil') await this.settlement.fulfil(data.id);
    else if (name === 'refund') await this.refunds.check(data.id);
    else if (name === 'sweep') await this.sweep();
    else if (name === 'recheck') await this.recheck();
    else if (name === 'deposits') await this.deposits.announceNew();
    else throw new Error(`Unknown job ${name}`);
  }

  private async sweep(): Promise<void> {
    const now = Date.now();
    const pending = await this.prisma.paymentAttempt.findMany({
      where: { status: 'PENDING', createdAt: { lt: new Date(now - PENDING_AFTER_MS) } },
    });
    for (const { id } of pending) await this.jobs.add('check', id);
    const unfinished = await this.prisma.paymentAttempt.findMany({
      where: {
        status: 'PAID',
        outcome: null,
        updatedAt: { lt: new Date(now - UNFINISHED_AFTER_MS) },
      },
    });
    for (const { id } of unfinished) await this.jobs.add('fulfil', id);
  }

  private async recheck(): Promise<void> {
    const failed = await this.prisma.paymentAttempt.findMany({
      where: {
        status: 'FAILED',
        gatewayOrderId: { not: null },
        createdAt: { gt: new Date(Date.now() - LATE_MONEY_MS) },
      },
    });
    for (const { id } of failed) await this.jobs.add('check', id);
    const refunds = await this.prisma.refund.findMany({
      where: { status: 'INITIATED', gatewayRefundId: { not: null } },
    });
    for (const { id } of refunds) await this.jobs.add('refund', id);
  }
}
