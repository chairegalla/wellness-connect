import { InjectQueue, Processor } from '@nestjs/bullmq';
import type { OnApplicationBootstrap } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { AppConfigService } from '../app-config/app-config.service.js';
import { JobProcessor } from '../jobs/job-processor.js';
import { ClaimQueryService } from './claim-query.service.js';
import { PolicyExpiryService } from './policy-expiry.service.js';
import { PolicySubmissionService } from './policy-submission.service.js';

export const INSURANCE_QUEUE = 'insurance';
const MINUTE_MS = 60_000;
/** How often each job runs. */
const JOBS = { submit: MINUTE_MS, queries: MINUTE_MS, expiry: 60 * MINUTE_MS };

/**
 * `submit` sends new and changed policies to the insurance desk, `queries` announces the questions
 * of insurers, and `expiry` asks patients to update policies that are over.
 */
@Processor(INSURANCE_QUEUE)
export class InsuranceProcessor extends JobProcessor implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(INSURANCE_QUEUE) private readonly queue: Queue,
    private readonly submissions: PolicySubmissionService,
    private readonly queries: ClaimQueryService,
    private readonly expiry: PolicyExpiryService,
    private readonly config: AppConfigService,
  ) {
    super();
  }

  onApplicationBootstrap(): void {
    for (const [name, every] of Object.entries(JOBS)) {
      // One try each: the next run does the same work.
      const job = { name, opts: { attempts: 1 } };
      // Not awaited: without Redis the API must still start.
      this.queue.upsertJobScheduler(name, { every }, job).catch((error: unknown) => {
        this.logger.error({ err: error, job: name }, 'Could not schedule an insurance job');
      });
    }
  }

  protected async run(job: Job): Promise<void> {
    // The app could not show any of it.
    if (!this.config.isOn('insurance')) return;
    if (job.name === 'submit') await this.submissions.sendNew();
    else if (job.name === 'queries') await this.queries.announceNew();
    else if (job.name === 'expiry') await this.expiry.notifyExpired();
    else throw new Error(`Unknown job ${job.name}`);
  }
}
