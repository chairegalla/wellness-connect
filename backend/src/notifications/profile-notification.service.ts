import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { NotificationService, type NewNotification } from './notification.service.js';

/** A message about one person, for every account linked to them. */
export type ProfileNotification = Omit<NewNotification, 'accountId'> & { profileId: string };

@Injectable()
export class ProfileNotificationService {
  constructor(private readonly notifications: NotificationService) {}

  /** The accounts to tell: linked to the person now, and already when it happened. */
  async recipients(
    profileId: string,
    happenedAt: Date,
    tx: Prisma.TransactionClient,
  ): Promise<string[]> {
    const links = await tx.profileLink.findMany({
      where: { profileId, endedAt: null, createdAt: { lte: happenedAt } },
    });
    return links.map(({ accountId }) => accountId);
  }

  /** Adds it to the inboxes. Pass the result to `push` once the transaction is complete. */
  async addToInboxes(
    accountIds: string[],
    notification: ProfileNotification,
    tx: Prisma.TransactionClient,
  ): Promise<NewNotification[]> {
    const messages = accountIds.map((accountId) => ({ accountId, ...notification }));
    for (const message of messages) await this.notifications.addToInbox(message, tx);
    return messages;
  }

  async push(messages: NewNotification[]): Promise<void> {
    for (const message of messages) await this.notifications.sendPush(message);
  }
}
