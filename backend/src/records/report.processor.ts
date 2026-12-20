import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { AppConfigService } from '../app-config/app-config.service.js';
import { JobProcessor } from '../jobs/job-processor.js';
import { ReportAnnouncementService } from './report-announcement.service.js';

export const REPORT_QUEUE = 'report-announcements';
const SYNC_EVERY_MS = 60_000;

/** Every minute, `sync` announces the reports that became ready since the last one. */
@Processor(REPORT_QUEUE)
export class ReportProcessor extends JobProcessor implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(REPORT_QUEUE) private readonly queue: Queue,
    private readonly announcements: ReportAnnouncementService,
    private readonly config: AppConfigService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // One try each: the next run does the same work.
    const job = { name: 'sync', opts: { attempts: 1 } };
    // Not awaited: without Redis the API must still start.
    this.queue.upsertJobScheduler('sync', { every: SYNC_EVERY_MS }, job).catch((error: unknown) => {
      this.logger.error({ err: error }, 'Could not schedule the search for new reports');
    });
  }

  protected async run(job: Job): Promise<void> {
    if (job.name !== 'sync') throw new Error(`Unknown job ${job.name}`);
    // The app could not open them.
    if (this.config.isOn('records')) await this.announcements.announceNew();
  }
}
