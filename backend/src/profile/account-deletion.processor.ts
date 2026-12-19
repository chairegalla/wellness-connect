import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { JobProcessor } from '../jobs/job-processor.js';
import { AccountErasureService } from './account-erasure.service.js';
import { DeletionSettlementService } from './deletion-settlement.service.js';

export const DELETION_QUEUE = 'account-deletion';
const SWEEP_EVERY_MS = 60 * 60 * 1000;

type Step = 'settle' | 'erase';
type DeletionJob = { requestId: string };

/** Adds a step, unless the same one is already waiting or running. */
export async function addDeletionJob(queue: Queue, step: Step, requestId: string): Promise<void> {
  await queue.add(step, { requestId }, { deduplication: { id: `${step}-${requestId}` } });
}

/**
 * Carries out account deletions. `settle` cancels and refunds right after the request, and `erase`
 * removes the app data 30 days later. The hourly `sweep` starts whatever is due. It goes by the
 * database, so nothing is forgotten if Redis loses its jobs or a step keeps failing.
 */
@Processor(DELETION_QUEUE)
export class AccountDeletionProcessor
  extends JobProcessor<DeletionJob>
  implements OnApplicationBootstrap
{
  constructor(
    @InjectQueue(DELETION_QUEUE) private readonly queue: Queue,
    private readonly prisma: PrismaService,
    private readonly settlement: DeletionSettlementService,
    private readonly erasure: AccountErasureService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the account deletion sweep');
      });
  }

  protected async run(job: Job<DeletionJob>): Promise<void> {
    if (job.name === 'settle') await this.settlement.settle(job.data.requestId);
    else if (job.name === 'erase') await this.erasure.erase(job.data.requestId);
    else if (job.name === 'sweep') await this.sweep();
    else throw new Error(`Unknown job ${job.name}`);
  }

  private async sweep(): Promise<void> {
    const requests = await this.prisma.dataRequest.findMany({
      where: {
        type: 'DELETION',
        OR: [{ status: 'PENDING' }, { status: 'IN_PROGRESS', dueAt: { lte: new Date() } }],
      },
    });
    for (const { id, status, dueAt } of requests) {
      if (status === 'PENDING' && dueAt <= new Date()) {
        // The data is still needed to cancel and refund, so someone has to look at this one.
        this.logger.error({ requestId: id }, 'Erasure is overdue: bookings are not settled yet');
      }
      await addDeletionJob(this.queue, status === 'PENDING' ? 'settle' : 'erase', id);
    }
  }
}
