import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { VisitFollowService } from './visit-follow.service.js';

export const VIDEO_QUEUE = 'video-visits';
const EVERY_MS = 60_000;

/**
 * Follows the video consultations every minute, also while they are turned off in the app, because
 * patients have paid for those that are booked.
 */
@Processor(VIDEO_QUEUE)
export class VideoProcessor extends JobProcessor implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(VIDEO_QUEUE) private readonly queue: Queue,
    private readonly visits: VisitFollowService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // One try: the next run does the same work.
    const job = { name: 'follow', opts: { attempts: 1 } };
    // Not awaited: without Redis the API must still start.
    this.queue.upsertJobScheduler('follow', { every: EVERY_MS }, job).catch((error: unknown) => {
      this.logger.error({ err: error }, 'Could not schedule the video visits');
    });
  }

  protected async run({ name }: Job): Promise<void> {
    if (name !== 'follow') throw new Error(`Unknown job ${name}`);
    await this.visits.followAll();
  }
}
