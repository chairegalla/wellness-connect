import { Injectable } from '@nestjs/common';
import type { PaymentAttempt, Prisma } from '../generated/prisma/client.js';
import {
  NotificationService,
  type NewNotification,
} from '../notifications/notification.service.js';

/** Messages about money, to the account that paid. */
@Injectable()
export class PaymentNoticeService {
  constructor(private readonly notifications: NotificationService) {}

  /** Adds it to the inbox. Pass the result to `push` once the transaction is complete. */
  async addToInbox(
    { id, accountId, profileId }: Pick<PaymentAttempt, 'id' | 'accountId' | 'profileId'>,
    { title, body }: { title: string; body: string },
    tx: Prisma.TransactionClient,
  ): Promise<NewNotification[]> {
    // A deleted account has no inbox any more.
    if ((await tx.account.count({ where: { id: accountId, status: 'ACTIVE' } })) === 0) return [];
    const message = {
      accountId,
      profileId: profileId ?? undefined,
      category: 'PAYMENTS' as const,
      title,
      body,
      deepLink: `/payment?id=${id}`,
    };
    await this.notifications.addToInbox(message, tx);
    return [message];
  }

  async push(messages: NewNotification[]): Promise<void> {
    for (const message of messages) await this.notifications.sendPush(message);
  }
}
