import { Injectable } from '@nestjs/common';
import type { PharmacyOrderStatus, Prisma } from '../generated/prisma/client.js';
import { SchedulingPort } from '../integrations/ports/scheduling.port.js';
import type { NewNotification } from '../notifications/notification.service.js';
import { ProfileNotificationService } from '../notifications/profile-notification.service.js';
import { currentSubstitution, type FullOrder, type OrderItem } from './order-amounts.js';

interface Message {
  title: string;
  text: string;
}

const STATUS: Partial<Record<PharmacyOrderStatus, Message>> = {
  PLACED: { title: 'Order placed', text: 'The pharmacy has your order' },
  ON_HOLD: { title: 'Order on hold', text: 'Open the app to see why, and what you can do' },
  VERIFIED: { title: 'Order verified', text: 'The pharmacist has checked your order' },
  PACKED: { title: 'Order packed', text: 'Your order is packed' },
  READY_FOR_PICKUP: { title: 'Order ready for pickup', text: 'Open the app for the pickup code' },
  OUT_FOR_DELIVERY: { title: 'Order on its way', text: 'Your order is out for delivery' },
  DELIVERED: { title: 'Order completed', text: 'Your order has been handed over' },
  CANCELLED: { title: 'Order cancelled', text: 'Whatever was paid goes back to you' },
};

/**
 * Tells the linked accounts what is new about an order. Shown on locked phones, so it never names a
 * medicine, and never repeats what the pharmacy wrote.
 */
@Injectable()
export class OrderNoticeService {
  constructor(
    private readonly notifications: ProfileNotificationService,
    private readonly scheduling: SchedulingPort,
  ) {}

  /** The name of the branch, for a message. Without it, the message still goes out. */
  async branchName(branchId: string): Promise<string | null> {
    const branches = await this.scheduling.listBranches().catch(() => []);
    return branches.find((branch) => branch.branchId === branchId)?.name ?? null;
  }

  /** Adds it to the inboxes. Pass the result to `push` once the transaction is complete. */
  async addToInboxes(
    before: FullOrder,
    after: FullOrder,
    branchName: string | null,
    tx: Prisma.TransactionClient,
  ): Promise<NewNotification[]> {
    const messages = newsOf(before, after, branchName);
    if (messages.length === 0) return [];
    const { id, profileId } = after;
    const accountIds = await this.notifications.recipients(profileId, new Date(), tx);
    const { fullName } = await tx.profile.findUniqueOrThrow({ where: { id: profileId } });
    const added: NewNotification[] = [];
    for (const { title, text } of messages) {
      const notification = {
        profileId,
        category: 'PHARMACY_ORDERS' as const,
        title,
        body: `${fullName} · ${text}`,
        deepLink: `/order?id=${id}`,
      };
      added.push(...(await this.notifications.addToInboxes(accountIds, notification, tx)));
    }
    return added;
  }

  push(messages: NewNotification[]): Promise<void> {
    return this.notifications.push(messages);
  }
}

function newsOf(before: FullOrder, after: FullOrder, branchName: string | null): Message[] {
  const status = statusNews(before, after, branchName);
  if (after.status === 'CANCELLED') return status;
  const pairs = after.items.map((item, index) => [before.items[index]!, item] as const);
  const news = [...status];
  if (pairs.some(([old, item]) => hasProposal(item) && !hasProposal(old))) {
    const text = 'One of your medicines is out of stock. Answer within 24 hours';
    news.push({ title: 'The pharmacy suggests a substitute', text });
  }
  if (pairs.some(([old, item]) => item.status === 'REMOVED' && isNewsThat(old, item))) {
    const text = 'An item is out of stock and was taken out. What you paid for it goes back to you';
    news.push({ title: 'Your order has changed', text });
  }
  return news;
}

function statusNews(before: FullOrder, after: FullOrder, branchName: string | null): Message[] {
  const { status, pickupCode } = after;
  const isRejectedAgain =
    status === 'ON_HOLD' &&
    after.items.some(
      (item, index) => item.status === 'REJECTED' && before.items[index]!.status !== 'REJECTED',
    );
  if (status === before.status && !isRejectedAgain) return [];
  // The pharmacy never had an order that was not paid. One that goes on was placed before.
  if (status === 'CANCELLED' && before.status === 'AWAITING_PAYMENT') return [];
  if (status === 'PLACED' && before.status !== 'AWAITING_PAYMENT') return [];
  if (status === 'READY_FOR_PICKUP' && pickupCode) {
    const text = `${branchName ?? 'The pharmacy'} · Pickup code ${pickupCode}`;
    return [{ title: 'Order ready for pickup', text }];
  }
  return STATUS[status] ? [STATUS[status]] : [];
}

const hasProposal = (item: OrderItem) =>
  item.status === 'ACTIVE' && currentSubstitution(item)?.status === 'PROPOSED';

/** Not when the patient has just declined the substitute. */
const isNewsThat = (old: OrderItem, item: OrderItem) =>
  old.status !== 'REMOVED' &&
  !item.substitutions.some(({ status, answeredAt }) => status === 'DECLINED' && answeredAt);
