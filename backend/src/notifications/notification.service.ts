import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { NotificationCategory, Prisma } from '../generated/prisma/client.js';
import { PushSender } from '../integrations/ports/push.port.js';

export interface NewNotification {
  accountId: string;
  /** The person it is about: the app switches to them when it is opened. */
  profileId?: string;
  category: NotificationCategory;
  /** Shown on locked phones: never health information. */
  title: string;
  body: string;
  /** The screen to open, as a path in the app. */
  deepLink?: string;
}

/** Promotions are off until the patient turns them on. */
export const isOnByDefault = (category: NotificationCategory) => category !== 'PROMOTIONS';

/** Messages to patients: an entry in the app's inbox, and a push notification to their phones. */
@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushSender,
  ) {}

  /** Adds an inbox entry. Pass the transaction client to save it with the change it tells about. */
  async addToInbox(
    notification: NewNotification,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<void> {
    await client.notification.create({ data: notification });
  }

  /** Sends a push, unless the patient has turned off this kind. The inbox already has the message, so a failure is logged and not repeated. */
  async sendPush(notification: NewNotification): Promise<void> {
    const { accountId, profileId, category, title, body, deepLink } = notification;
    try {
      if (!(await this.isWanted(accountId, category))) return;
      const devices = await this.prisma.deviceToken.findMany({ where: { accountId } });
      if (devices.length === 0) return;
      const data = deepLink ? { deepLink, ...(profileId && { profileId }) } : undefined;
      const results = await this.push.send(
        devices.map(({ token: deviceToken }) => ({ deviceToken, title, body, data })),
      );
      const gone = results.filter(({ status }) => status === 'invalid-token');
      await this.prisma.deviceToken.deleteMany({
        where: { token: { in: gone.map(({ deviceToken }) => deviceToken) } },
      });
    } catch (error) {
      this.logger.error({ err: error }, 'Push notification not sent');
    }
  }

  private async isWanted(accountId: string, category: NotificationCategory): Promise<boolean> {
    if (category === 'ACCOUNT_SECURITY') return true;
    const preference = await this.prisma.notificationPreference.findUnique({
      where: { accountId_category: { accountId, category } },
    });
    if (!(preference?.pushEnabled ?? isOnByDefault(category))) return false;
    if (category !== 'PROMOTIONS') return true;
    // The law asks for a consent, which the patient can withdraw on another screen.
    const consents = await this.prisma.consent.count({
      where: { accountId, type: 'PROMOTIONS', withdrawnAt: null },
    });
    return consents > 0;
  }
}
