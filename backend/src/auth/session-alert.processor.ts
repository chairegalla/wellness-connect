import { Processor } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { JobProcessor } from '../jobs/job-processor.js';
import {
  SESSION_ALERT_QUEUE,
  SessionAlertService,
  type SessionAlert,
} from './session-alert.service.js';

@Processor(SESSION_ALERT_QUEUE)
export class SessionAlertProcessor extends JobProcessor<{ sessionId: string }> {
  constructor(private readonly alerts: SessionAlertService) {
    super();
  }

  protected async run({ name, data, attemptsMade }: Job<{ sessionId: string }>): Promise<void> {
    await this.alerts.send(name as SessionAlert, data.sessionId, attemptsMade === 0);
  }
}
