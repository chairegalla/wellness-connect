import {
  notificationPageSchema,
  pushPreferencesSchema,
  type NotificationPage,
} from '@wellness/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DAY_MS } from '../config/india-time.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { NotificationCategory } from '../generated/prisma/client.js';
import type { MockPushAdapter } from '../integrations/mock/mock-push.adapter.js';
import { PushSender } from '../integrations/ports/push.port.js';
import { TestApi } from '../testing/test-api.js';
import { InboxService } from './inbox.service.js';
import { NotificationService } from './notification.service.js';
import { NotificationsModule } from './notifications.module.js';

describe('notifications', () => {
  let api: TestApi;
  let prisma: PrismaService;
  let service: NotificationService;
  let pushed: MockPushAdapter['sent'];
  let token: string;
  let accountId: string;
  let profileId: string;

  beforeAll(async () => {
    api = await TestApi.start([NotificationsModule]);
    prisma = api.prisma;
    service = api.app.get(NotificationService);
    pushed = api.app.get<MockPushAdapter>(PushSender).sent;
  }, 180_000);
  beforeEach(async () => {
    await api.reset();
    pushed.length = 0;
    const person = { mobile: '+919444400041', dateOfBirth: '1990-01-15' };
    const registered = await api.register(person);
    ({ accessToken: token, accountId } = registered);
    profileId = registered.profile.id;
    await prisma.deviceToken.create({
      data: { accountId, deviceId: 'device-phone', token: 'push-token', platform: 'ANDROID' },
    });
  });
  afterAll(() => api?.stop());

  async function send(
    category: NotificationCategory = 'APPOINTMENTS',
    title = 'Hello',
    about?: string,
  ) {
    const message = { accountId, category, title, body: 'Text', profileId: about };
    await service.addToInbox(message);
    await service.sendPush(message);
  }
  const page = async (query = ''): Promise<NotificationPage> =>
    notificationPageSchema.parse(
      (await api.call('get', `notifications${query}`, undefined, token).expect(200)).body,
    );
  const read = (body: object, accessToken = token) =>
    api.call('post', 'notifications/read', body, accessToken);
  const setPush = (body: object) => api.call('patch', 'notification-preferences', body, token);

  describe('preferences', () => {
    it('are all on at first, except promotions', async () => {
      const { body } = await api.call('get', 'notification-preferences', undefined, token);
      expect(pushPreferencesSchema.parse(body)).toEqual({
        appointments: true,
        reports: true,
        payments: true,
        'pharmacy-orders': true,
        insurance: true,
        promotions: false,
      });
    });

    it('a category that is off still writes to the inbox and sends no push', async () => {
      const { body } = await setPush({ 'pharmacy-orders': false }).expect(200);
      expect(body).toMatchObject({ 'pharmacy-orders': false, appointments: true });

      await send('PHARMACY_ORDERS', 'Your order is on its way');
      expect(pushed).toEqual([]);
      expect((await page()).notifications[0]).toMatchObject({
        category: 'pharmacy-orders',
        title: 'Your order is on its way',
        isRead: false,
      });

      await send('APPOINTMENTS');
      expect(pushed).toHaveLength(1);
      await setPush({ 'pharmacy-orders': true }).expect(200);
      await send('PHARMACY_ORDERS');
      expect(pushed).toHaveLength(2);
    });

    it('never stop messages about account security', async () => {
      await setPush({ 'account-security': false }).expect(400);
      await send('ACCOUNT_SECURITY');
      expect(pushed).toHaveLength(1);
    });

    it('promotions need to be turned on, and the consent to them', async () => {
      await send('PROMOTIONS');
      await setPush({ promotions: true }).expect(200);
      await send('PROMOTIONS');
      expect(pushed).toEqual([]);

      const consent = await prisma.consent.create({
        data: { accountId, type: 'PROMOTIONS', textVersion: '1.0' },
      });
      await send('PROMOTIONS');
      expect(pushed).toHaveLength(1);

      await prisma.consent.update({
        where: { id: consent.id },
        data: { withdrawnAt: new Date() },
      });
      await send('PROMOTIONS');
      expect(pushed).toHaveLength(1);
    });
  });

  describe('the inbox', () => {
    it('lists the newest first, page by page', async () => {
      for (let index = 1; index <= 32; index++) await send('REPORTS', `Message ${index}`);

      const first = await page();
      expect(first.notifications).toHaveLength(30);
      expect(first.notifications[0]!.title).toBe('Message 32');
      expect(first.unreadCount).toBe(32);

      const second = await page(`?before=${first.nextBefore}`);
      expect(second.notifications.map(({ title }) => title)).toEqual(['Message 2', 'Message 1']);
      expect(second.nextBefore).toBeNull();
    });

    it('marks one as read, or everything up to one, but not what came later', async () => {
      for (const title of ['One', 'Two', 'Three']) await send('REPORTS', title);
      const { notifications } = await page();
      const [three, two, one] = notifications;

      expect((await read({ id: two!.id }).expect(200)).body).toEqual({ unreadCount: 2 });
      await send('REPORTS', 'Four');
      expect((await read({ upTo: three!.id }).expect(200)).body).toEqual({ unreadCount: 1 });

      const after = (await page()).notifications;
      expect(after.filter(({ isRead }) => !isRead).map(({ title }) => title)).toEqual(['Four']);
      expect(after.find(({ id }) => id === one!.id)!.isRead).toBe(true);
    });

    it("never shows or changes someone else's messages", async () => {
      await send();
      const other = await api.register({ mobile: '+919444400042', dateOfBirth: '1985-01-15' });
      const { id } = (await page()).notifications[0]!;

      const { body } = await api.call('get', 'notifications', undefined, other.accessToken);
      expect(body).toEqual({ notifications: [], unreadCount: 0, nextBefore: null });
      await read({ id }, other.accessToken).expect(200);
      expect((await page()).unreadCount).toBe(1);
    });

    it('hides messages about a person whose records are no longer shared', async () => {
      const member = await prisma.profile.create({
        data: {
          hisPatientId: 'MRN-TEST-1',
          fullName: 'Test Member',
          dateOfBirth: new Date('1960-01-01'),
          gender: 'FEMALE',
        },
      });
      const link = await prisma.profileLink.create({
        data: { accountId, profileId: member.id, relationship: 'PARENT' },
      });
      await send('REPORTS', 'A report is ready', member.id);
      await send('REPORTS', 'Mine', profileId);
      expect((await page()).unreadCount).toBe(2);

      await prisma.profileLink.update({
        where: { id: link.id },
        data: { endedAt: new Date(), endReason: 'REVOKED_BY_MEMBER' },
      });

      const { notifications, unreadCount } = await page();
      expect(notifications.map(({ title }) => title)).toEqual(['Mine']);
      expect(unreadCount).toBe(1);
    });

    it('keeps messages for 90 days', async () => {
      await send('REPORTS', 'Old');
      await send('REPORTS', 'Recent');
      const age = (title: string, days: number) =>
        prisma.notification.updateMany({
          where: { title },
          data: { createdAt: new Date(Date.now() - days * DAY_MS) },
        });
      await age('Old', 91);
      await age('Recent', 89);
      expect((await page()).notifications.map(({ title }) => title)).toEqual(['Recent']);

      await expect(api.app.get(InboxService).deleteOld()).resolves.toBe(1);
      await expect(prisma.notification.count()).resolves.toBe(1);
    });

    it('ignores a page that does not exist', async () => {
      await send();
      expect((await page('?before=nonsense')).notifications).toHaveLength(1);
      await read({}).expect(400);
    });
  });
});
