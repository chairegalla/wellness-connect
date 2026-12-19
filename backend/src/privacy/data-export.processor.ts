import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { DataExportService, EXPORT_QUEUE } from './data-export.service.js';

const SWEEP_EVERY_MS = 60 * 60 * 1000;

/** `build` prepares one export. The hourly `sweep` restarts lost ones and deletes expired files. */
@Processor(EXPORT_QUEUE)
export class DataExportProcessor
  extends JobProcessor<{ requestId: string }>
  implements OnApplicationBootstrap
{
  constructor(
    @InjectQueue(EXPORT_QUEUE) private readonly queue: Queue,
    private readonly exports: DataExportService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the data export sweep');
      });
  }

  protected async run(job: Job<{ requestId: string }>): Promise<void> {
    if (job.name === 'build') await this.exports.build(job.data.requestId);
    else if (job.name === 'sweep') await this.exports.sweep();
    else throw new Error(`Unknown job ${job.name}`);
  }
}
