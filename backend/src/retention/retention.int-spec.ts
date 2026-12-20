import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY_MS } from '../config/india-time.js';
import { FamilyModule } from '../family/family.module.js';
import type { PrismaService } from '../database/prisma.service.js';
import { FileStorage } from '../integrations/ports/file-storage.port.js';
import { RedisService } from '../redis/redis.service.js';
import { addPharmacyOrder } from '../testing/pharmacy-order.js';
import { PDF } from '../testing/test-files.js';
import { TestApi } from '../testing/test-api.js';
import { RetentionModule } from './retention.module.js';
import { RETENTION_DAYS, RetentionService } from './retention.service.js';

const PERSON = { mobile: '+919333300001', dateOfBirth: '1990-01-15' };
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

describe('deleting old data', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let retention: RetentionService;
  let user: Awaited<ReturnType<TestApi['register']>>;

  beforeAll(async () => {
    api = await TestApi.start([FamilyModule, RetentionModule]);
    prisma = api.prisma;
    retention = api.app.get(RetentionService);
  }, 180_000);
  afterAll(() => api?.stop());
  beforeEach(async () => {
    await api.reset();
    user = await api.register(PERSON);
  });
  afterEach(() => vi.restoreAllMocks());

  it('deletes inbox entries after 90 days', async () => {
    const add = (title: string, createdAt: Date) =>
      prisma.notification.create({
        data: { accountId: user.accountId, category: 'PAYMENTS', title, body: 'b', createdAt },
      });
    await add('old', daysAgo(RETENTION_DAYS.notifications + 1));
    await add('kept', daysAgo(RETENTION_DAYS.notifications - 1));

    await retention.run();

    const titles = (await prisma.notification.findMany()).map(({ title }) => title);
    expect(titles).toContain('kept');
    expect(titles).not.toContain('old');
  });

  it('deletes problem reports after a year', async () => {
    const add = (reference: string, createdAt: Date) =>
      prisma.problemReport.create({
        data: {
          id: randomUUID(),
          accountId: user.accountId,
          reference,
          topic: 'other',
          kind: 'idea',
          appVersion: '1.0.0',
          deviceModel: 'Pixel 9',
          platform: 'ANDROID',
          createdAt,
        },
      });
    await add('OLD', daysAgo(366));
    await add('KEPT', daysAgo(364));

    await retention.run();

    await expect(prisma.problemReport.findMany()).resolves.toMatchObject([{ reference: 'KEPT' }]);
  });

  it('deletes sessions a year after they were closed or ran out, with their tokens', async () => {
    const add = (deviceId: string, expiresAt: Date, endedAt: Date | null = null) =>
      prisma.session.create({
        data: {
          accountId: user.accountId,
          deviceId,
          deviceModel: 'Pixel 9',
          platform: 'ANDROID',
          expiresAt,
          endedAt,
          refreshTokens: { create: { tokenHash: randomUUID(), expiresAt } },
        },
      });
    await add('closed', daysAgo(-5), daysAgo(366));
    await add('ran-out', daysAgo(366));
    await add('kept', daysAgo(360), daysAgo(364));

    await retention.run();

    const devices = (await prisma.session.findMany()).map(({ deviceId }) => deviceId);
    expect(devices.sort()).toEqual(['device-phone', 'kept']);
    await expect(prisma.refreshToken.count()).resolves.toBe(2);
    // The patient is still signed in.
    await api.call('get', 'family', undefined, user.accessToken).expect(200);
  });

  it('keeps nothing about one-time codes for more than a day', async () => {
    await api.call('post', 'auth/otp/request', { mobile: PERSON.mobile, purpose: 'sign-in' });
    const redis = api.app.get(RedisService);
    const keys = await redis.keys('wellness:otp:*');

    expect(keys.length).toBeGreaterThan(1);
    for (const key of keys) {
      const seconds = await redis.ttl(key.slice('wellness:'.length));
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(24 * 60 * 60);
    }
  });

  describe('people whom no account is linked to', () => {
    /** A family member whose link ended this many days ago. Null: it has not ended. */
    async function addMember(endedDaysAgo: number | null, accountId = user.accountId) {
      const profile = await prisma.profile.create({
        data: {
          hisPatientId: `MRN-${randomUUID()}`,
          fullName: 'Asha Rao',
          dateOfBirth: new Date('1960-01-01'),
          gender: 'FEMALE',
          createdAt: daysAgo(400),
          links: {
            create: {
              accountId,
              relationship: 'PARENT',
              createdAt: daysAgo(400),
              ...(endedDaysAgo !== null && {
                endedAt: daysAgo(endedDaysAgo),
                endReason: 'REMOVED_BY_HOLDER' as const,
              }),
            },
          },
        },
      });
      return profile.id;
    }
    const exists = async (id: string) =>
      (await prisma.profile.findUnique({ where: { id } })) !== null;

    it('are erased after 30 days, with their files, and the audit log says so', async () => {
      const id = await addMember(31);
      const fileKey = randomUUID();
      const files = api.app.get(FileStorage);
      await files.save(fileKey, { fileName: 'a.pdf', contentType: 'application/pdf', data: PDF });
      await prisma.prescriptionUpload.create({
        data: { id: randomUUID(), profileId: id, fileKey },
      });

      await retention.run();

      await expect(exists(id)).resolves.toBe(false);
      await expect(files.read(fileKey)).rejects.toThrow();
      await expect(
        prisma.auditLog.findMany({ where: { action: 'profile.erased', entityId: id } }),
      ).resolves.toMatchObject([{ actorType: 'SYSTEM', actorId: 'retention' }]);
      await expect(exists(user.profile.id)).resolves.toBe(true);
    });

    it('stay for 30 days, and while anyone is linked to them', async () => {
      const recent = await addMember(29);
      const shared = await addMember(100);
      const other = await api.register({ mobile: '+919333300002', dateOfBirth: '1991-01-15' });
      await prisma.profileLink.create({
        data: { accountId: other.accountId, profileId: shared, relationship: 'OTHER' },
      });
      const linked = await addMember(null);

      await retention.run();

      for (const id of [recent, shared, linked]) await expect(exists(id)).resolves.toBe(true);
    });

    it('stay while the data of a deleted account waits for its own 30 days', async () => {
      const other = await api.register({ mobile: '+919333300002', dateOfBirth: '1991-01-15' });
      const id = await addMember(31, other.accountId);
      await prisma.account.update({
        where: { id: other.accountId },
        data: { status: 'DISABLED', disabledAt: new Date() },
      });

      await retention.run();

      await expect(exists(id)).resolves.toBe(true);
    });

    it('stay while an order is on its way', async () => {
      const id = await addMember(31);
      await addPharmacyOrder(api, id);

      await retention.run();

      await expect(exists(id)).resolves.toBe(true);
    });
  });

  it('goes on with the rest when one kind fails, and reports the failure', async () => {
    vi.spyOn(prisma.notification, 'deleteMany').mockRejectedValueOnce(new Error('Timeout'));
    await prisma.session.updateMany({ data: { endedAt: daysAgo(400) } });

    await expect(retention.run()).rejects.toThrow('Some old data was not deleted');

    await expect(prisma.session.count()).resolves.toBe(0);
  });
});
