import { Injectable } from '@nestjs/common';
import { DAY_MS } from '../config/india-time.js';
import { PrismaService } from '../database/prisma.service.js';
import type { NotificationCategory, Prisma } from '../generated/prisma/client.js';
import { isOnByDefault } from './notification.service.js';

const PAGE_SIZE = 30;
const KEPT_MS = 90 * DAY_MS;

/** The categories as the app names them. Security messages cannot be turned off. */
const CATEGORY = {
  appointments: 'APPOINTMENTS',
  reports: 'REPORTS',
  payments: 'PAYMENTS',
  'pharmacy-orders': 'PHARMACY_ORDERS',
  insurance: 'INSURANCE',
  promotions: 'PROMOTIONS',
} as const satisfies Record<string, NotificationCategory>;

export type PushCategory = keyof typeof CATEGORY;
export const PUSH_CATEGORIES = Object.keys(CATEGORY) as [PushCategory, ...PushCategory[]];
export type PushPreferences = Record<PushCategory, boolean>;

const nameOf = (category: NotificationCategory) =>
  PUSH_CATEGORIES.find((name) => CATEGORY[name] === category) ?? 'account-security';

export interface InboxPage {
  notifications: {
    id: string;
    category: PushCategory | 'account-security';
    title: string;
    body: string;
    deepLink: string | null;
    profileId: string | null;
    createdAt: string;
    isRead: boolean;
  }[];
  unreadCount: number;
  nextBefore: string | null;
}

/** The messages that were sent to an account, and which kinds may also be pushed. */
@Injectable()
export class InboxService {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first. IDs grow with time, so they also mark where a page ends. */
  async page(accountId: string, before?: string): Promise<InboxPage> {
    const [found, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { ...visibleTo(accountId), ...(before && { id: { lt: before } }) },
        orderBy: { id: 'desc' },
        take: PAGE_SIZE + 1,
      }),
      this.countUnread(accountId),
    ]);
    const shown = found.slice(0, PAGE_SIZE);
    return {
      notifications: shown.map(
        ({ id, category, title, body, deepLink, profileId, createdAt, readAt }) => ({
          id,
          category: nameOf(category),
          title,
          body,
          deepLink,
          profileId,
          createdAt: createdAt.toISOString(),
          isRead: readAt !== null,
        }),
      ),
      unreadCount,
      nextBefore: found.length > PAGE_SIZE ? shown.at(-1)!.id : null,
    };
  }

  countUnread(accountId: string): Promise<number> {
    return this.prisma.notification.count({ where: { ...visibleTo(accountId), readAt: null } });
  }

  /** Marks one as read, or one and everything older. Not what arrived while the list was open. */
  async markRead(accountId: string, target: { id: string } | { upTo: string }): Promise<number> {
    const id = 'id' in target ? target.id : { lte: target.upTo };
    await this.prisma.notification.updateMany({
      where: { accountId, id, readAt: null },
      data: { readAt: new Date() },
    });
    return this.countUnread(accountId);
  }

  async preferences(accountId: string): Promise<PushPreferences> {
    const changed = await this.prisma.notificationPreference.findMany({ where: { accountId } });
    const isOn = (category: NotificationCategory) =>
      changed.find((item) => item.category === category)?.pushEnabled ?? isOnByDefault(category);
    return Object.fromEntries(
      PUSH_CATEGORIES.map((name) => [name, isOn(CATEGORY[name])]),
    ) as PushPreferences;
  }

  async setPreferences(
    accountId: string,
    changes: Partial<PushPreferences>,
  ): Promise<PushPreferences> {
    await this.prisma.$transaction(
      PUSH_CATEGORIES.filter((name) => changes[name] !== undefined).map((name) => {
        const category = CATEGORY[name];
        const pushEnabled = changes[name]!;
        return this.prisma.notificationPreference.upsert({
          where: { accountId_category: { accountId, category } },
          create: { accountId, category, pushEnabled },
          update: { pushEnabled },
        });
      }),
    );
    return this.preferences(accountId);
  }

  async deleteOld(): Promise<number> {
    const { count } = await this.prisma.notification.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - KEPT_MS) } },
    });
    return count;
  }
}

/** Nothing about a person whose records the account can no longer see. */
function visibleTo(accountId: string): Prisma.NotificationWhereInput {
  return {
    accountId,
    createdAt: { gte: new Date(Date.now() - KEPT_MS) },
    OR: [{ profileId: null }, { profile: { links: { some: { accountId, endedAt: null } } } }],
  };
}
