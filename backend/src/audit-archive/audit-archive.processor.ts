import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { AuditArchiveService } from './audit-archive.service.js';

export const AUDIT_ARCHIVE_QUEUE = 'audit-archive';
const EVERY_MS = 60_000;

@Processor(AUDIT_ARCHIVE_QUEUE)
export class AuditArchiveProcessor extends JobProcessor implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(AUDIT_ARCHIVE_QUEUE) private readonly queue: Queue,
    private readonly archive: AuditArchiveService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // One try each: the next run does the same work.
    const job = { name: 'copy', opts: { attempts: 1 } };
    // Not awaited: without Redis the API must still start.
    this.queue.upsertJobScheduler('copy', { every: EVERY_MS }, job).catch((error: unknown) => {
      this.logger.error({ err: error }, 'Could not schedule the copy of the audit log');
    });
  }

  protected async run(): Promise<void> {
    await this.archive.copyNew();
  }
}
