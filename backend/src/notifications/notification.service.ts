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

  /** Sends a push. The inbox already has the message, so a failure is logged and not repeated. */
  async sendPush(notification: NewNotification): Promise<void> {
    const { accountId, profileId, title, body, deepLink } = notification;
    try {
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
}
