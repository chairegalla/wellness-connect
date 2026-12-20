import { z } from 'zod';

/** The kinds of push messages a patient can turn off. Messages about account security always come. */
export const PUSH_CATEGORIES = [
  'appointments',
  'reports',
  'payments',
  'pharmacy-orders',
  'insurance',
  'promotions',
] as const;

export const notificationSchema = z.object({
  id: z.uuid(),
  category: z.enum([...PUSH_CATEGORIES, 'account-security']),
  title: z.string(),
  body: z.string(),
  /** The screen it opens, as a path in the app. */
  deepLink: z.string().nullable(),
  /** Whom it is about: switch to this person before opening the screen. Null for the account. */
  profileId: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  isRead: z.boolean(),
});

/**
 * Response of GET /v1/notifications, newest first, of the last 90 days. `?before=` takes `nextBefore`
 * for the next page; it is null on the last one.
 */
export const notificationPageSchema = z.object({
  notifications: z.array(notificationSchema),
  unreadCount: z.number(),
  nextBefore: z.uuid().nullable(),
});

/**
 * Response of POST /v1/notifications/read. Its body is `{ id }` for one, or `{ upTo }` with the
 * newest ID on the screen for that one and all older ones.
 */
export const unreadCountSchema = z.object({ unreadCount: z.number() });

/**
 * Response of GET /v1/notification-preferences, and of PATCH with the categories to change. False:
 * no push, but the message is still in the inbox.
 */
export const pushPreferencesSchema = z.object({
  appointments: z.boolean(),
  reports: z.boolean(),
  payments: z.boolean(),
  'pharmacy-orders': z.boolean(),
  insurance: z.boolean(),
  promotions: z.boolean(),
});

export type AppNotification = z.infer<typeof notificationSchema>;
export type NotificationPage = z.infer<typeof notificationPageSchema>;
export type PushPreferences = z.infer<typeof pushPreferencesSchema>;
