import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import { CHANGE_QUEUE, ChangeService } from './change.service.js';
import { HospitalChangeService } from './hospital-change.service.js';
import { NoShowService } from './no-show.service.js';
import { ReminderService } from './reminder.service.js';

const SWEEP_EVERY_MS = 60_000;

/** `settle` and `no-show` jobs have the first and a `remind` job the second. */
type ChangeJob = { appointmentId: string; reminderId: string };

/**
 * `settle` sends the refund of a cancellation, `remind` sends one reminder, and `no-show` deals
 * with a video consultation that the patient did not join. Every minute the `sweep` starts the
 * reminders and no-show checks that are due, the refunds that were missed, and a `sync` with what
 * has changed in the hospital system.
 */
@Processor(CHANGE_QUEUE)
export class ChangeProcessor extends JobProcessor<ChangeJob> implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(CHANGE_QUEUE) private readonly queue: Queue,
    private readonly changes: ChangeService,
    private readonly reminders: ReminderService,
    private readonly noShows: NoShowService,
    private readonly hospitalChanges: HospitalChangeService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    // Not awaited: without Redis the API must still start.
    this.queue
      .upsertJobScheduler('sweep', { every: SWEEP_EVERY_MS }, { name: 'sweep' })
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Could not schedule the appointment reminders');
      });
  }

  protected async run(job: Job<ChangeJob>): Promise<void> {
    if (job.name === 'settle') await this.changes.settle(job.data.appointmentId);
    else if (job.name === 'remind') await this.reminders.send(job.data.reminderId);
    else if (job.name === 'no-show') await this.noShows.check(job.data.appointmentId);
    else if (job.name === 'sync') await this.hospitalChanges.sync();
    else if (job.name === 'sweep') await this.sweep();
    else throw new Error(`Unknown job ${job.name}`);
  }

  private async sweep(): Promise<void> {
    for (const reminderId of await this.reminders.due()) {
      const deduplication = { id: `remind-${reminderId}` };
      await this.queue.add('remind', { reminderId }, { deduplication });
    }
    for (const appointmentId of await this.noShows.due()) {
      const deduplication = { id: `no-show-${appointmentId}` };
      await this.queue.add('no-show', { appointmentId }, { deduplication });
    }
    await this.changes.settleStuck();
    await this.queue.add('sync', {}, { deduplication: { id: 'sync' } });
  }
}
