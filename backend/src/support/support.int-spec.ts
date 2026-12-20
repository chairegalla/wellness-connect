import { randomUUID } from 'node:crypto';
import { newProblemReportSchema, problemReportSchema } from '@wellness/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TestApi } from '../testing/test-api.js';
import { SupportModule } from './support.module.js';

describe('problem reports', () => {
  let api: TestApi;
  let accessToken: string;
  let accountId: string;

  beforeAll(async () => {
    api = await TestApi.start([SupportModule]);
  }, 180_000);

  beforeEach(async () => {
    await api.reset();
    const person = { mobile: '+919000000001', dateOfBirth: '1986-03-14' };
    ({ accessToken, accountId } = await api.register(person));
  });

  afterAll(() => api?.stop());

  const newReport = () =>
    newProblemReportSchema.parse({
      id: randomUUID(),
      topic: 'payments',
      kind: 'does-not-work',
      appVersion: '1.4.0',
      deviceModel: 'Pixel 9',
      platform: 'ANDROID',
    });
  const send = (body: object, token = accessToken) =>
    api.call('post', 'problem-reports', body, token);

  it('keeps the app version and the phone model, and answers with a reference', async () => {
    const report = newReport();
    const { body } = await send(report).expect(201);
    const { reference } = problemReportSchema.parse(body);
    expect(reference).toMatch(/^[2-9A-Z]{8}$/);
    await expect(api.prisma.problemReport.findMany()).resolves.toEqual([
      { ...report, accountId, reference, createdAt: expect.any(Date) },
    ]);
  });

  it('gives the same reference when the same report is sent again', async () => {
    const report = newReport();
    const [first, second] = await Promise.all([send(report), send(report)]);
    expect(first.status).toBe(201);
    expect(second.body).toEqual(first.body);
    await expect(api.prisma.problemReport.count()).resolves.toBe(1);
  });

  it('refuses anything that could hold health data', async () => {
    const report = newReport();
    for (const changes of [
      { text: 'My HIV report does not open' },
      { profileId: randomUUID() },
      { topic: 'HIV report' },
      { kind: 'My sugar level is wrong' },
      { appVersion: '1.4.0 diabetes' },
    ]) {
      await send({ ...report, ...changes }).expect(400);
    }
    await expect(api.prisma.problemReport.count()).resolves.toBe(0);
  });

  it('never gives away the report of another account, and needs a sign-in', async () => {
    const report = newReport();
    await send(report).expect(201);
    const other = { mobile: '+919000000002', dateOfBirth: '1983-11-02' };
    const { accessToken: otherToken } = await api.register(other);
    const { body } = await send(report, otherToken).expect(409);
    expect(body).not.toHaveProperty('reference');
    await api.call('post', 'problem-reports', report).expect(401);
  });
});
