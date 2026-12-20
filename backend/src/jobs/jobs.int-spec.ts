import { BullModule, Processor, getQueueToken } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { RedisContainer, type StartedRedisContainer } from '@testcontainers/redis';
import type { Job, Queue } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { REDACTED } from '../logging/redact.js';
import { JobProcessor, type JobData } from './job-processor.js';
import { DEFAULT_JOB_OPTIONS, JobsModule } from './jobs.module.js';

const QUEUE = 'test';
const WAIT = { timeout: 10_000, interval: 50 };

@Processor(QUEUE)
class TestProcessor extends JobProcessor {
  readonly runs: { name: string; data: JobData }[] = [];

  protected async run(job: Job<JobData>): Promise<void> {
    this.runs.push({ name: job.name, data: job.data });
    const failures = Number(job.data.failures ?? 0);
    if (job.attemptsMade < failures) throw new Error('No reply for +919000000001');
  }
}

@Processor('elsewhere')
class ElsewhereProcessor extends TestProcessor {}

describe('job queues', () => {
  let container: StartedRedisContainer;
  let moduleRef: TestingModule;
  let queue: Queue;
  let processor: TestProcessor;

  beforeAll(async () => {
    container = await new RedisContainer('redis:8-alpine').start();
    vi.stubEnv('REDIS_URL', container.getConnectionUrl());
    moduleRef = await Test.createTestingModule({
      imports: [JobsModule, BullModule.registerQueue({ name: QUEUE })],
      providers: [TestProcessor],
    }).compile();
    await moduleRef.init();
    queue = moduleRef.get(getQueueToken(QUEUE));
    processor = moduleRef.get(TestProcessor);
  }, 180_000);

  afterAll(async () => {
    await moduleRef?.close();
    await container?.stop();
    vi.unstubAllEnvs();
  });

  async function waitFor(id: string | undefined, state: 'completed' | 'failed'): Promise<Job> {
    await vi.waitFor(async () => expect(await queue.getJobState(id!)).toBe(state), WAIT);
    return (await queue.getJob(id!))!;
  }

  it('runs a job with its data and the shared retry rules', async () => {
    const job = await queue.add('release-hold', { holdId: 'hold-1' });
    await waitFor(job.id, 'completed');

    expect(processor.runs).toContainEqual({ name: 'release-hold', data: { holdId: 'hold-1' } });
    expect(job.opts).toMatchObject({
      attempts: DEFAULT_JOB_OPTIONS.attempts,
      backoff: DEFAULT_JOB_OPTIONS.backoff,
    });
  });

  it('retries a failing job until it succeeds', async () => {
    const job = await queue.add('flaky', { failures: 2 }, { backoff: 10 });
    const finished = await waitFor(job.id, 'completed');

    expect(finished.attemptsMade).toBe(3);
  });

  it('gives up after the last attempt, keeping the job without personal data in its error', async () => {
    const log = vi.spyOn(Logger.prototype, 'error');
    const job = await queue.add('broken', { failures: 99 }, { attempts: 2, backoff: 10 });
    const failed = await waitFor(job.id, 'failed');

    expect(failed.attemptsMade).toBe(2);
    expect(failed.failedReason).toBe(`No reply for ${REDACTED}`);
    expect(JSON.stringify(failed.stacktrace)).not.toContain('9000000001');
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ queue: QUEUE, job: 'broken', attempt: 2, maxAttempts: 2 }),
      'Job failed',
    );
  });

  it('logs a worker connection error instead of crashing', () => {
    const log = vi.spyOn(Logger.prototype, 'error');
    processor.worker.emit('error', new Error('connection lost'));

    expect(log).toHaveBeenCalledWith({ err: expect.any(Error) }, 'Job worker error');
  });

  it('holds a delayed job until it is due', async () => {
    const job = await queue.add('later', {}, { delay: 60_000 });

    await expect(queue.getJobState(job.id!)).resolves.toBe('delayed');
    await job.remove();
  });

  it('leaves the jobs to others with RUN_JOBS=false', async () => {
    vi.stubEnv('RUN_JOBS', 'false');
    vi.resetModules();
    const { JobsModule: WithoutJobs } = await import('./jobs.module.js');
    const other = await Test.createTestingModule({
      imports: [WithoutJobs, BullModule.registerQueue({ name: 'elsewhere' })],
      providers: [ElsewhereProcessor],
    }).compile();
    await other.init();
    const elsewhere: Queue = other.get(getQueueToken('elsewhere'));

    const job = await elsewhere.add('release-hold', {});
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(await elsewhere.getWorkersCount()).toBe(0);
    expect(await elsewhere.getJobState(job.id!)).toBe('waiting');
    await other.close();
  });
});
