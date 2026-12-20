import type { TFunction } from 'i18next';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { z } from 'zod';

/** iPhones keep no more than 64 reminders of an app, and Android no more than 500. */
export const MAX_REMINDERS = Platform.OS === 'ios' ? 60 : 400;

const CHANNEL = 'medicines';
const DOSE = 'dose';
const REFILL = 'refill';
const TAKEN = 'taken';
const SKIP = 'skip';
const ORDER = 'order';

const targetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal(DOSE),
    profileId: z.string(),
    medicationId: z.string(),
    scheduledAt: z.string(),
  }),
  z.object({ kind: z.literal(REFILL), profileId: z.string(), medicationId: z.string() }),
  /** Says that the later reminders could not be set yet. */
  z.object({ kind: z.literal('renew'), profileId: z.string() }),
]);
export type ReminderTarget = z.infer<typeof targetSchema>;

export type Reminder = {
  id: string;
  /** In milliseconds. Shown at once when it has passed. */
  at: number;
  title: string;
  body: string;
  target: ReminderTarget;
};

/** What the patient did with a reminder. */
export type Answer = { target: ReminderTarget; action: 'taken' | 'skipped' | 'order' | 'open' };

/** The look and the buttons of the reminders, in the language of the app. */
export async function setUpReminders(t: TFunction): Promise<void> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  // The buttons open the app: without it running, the phone would not pass the answer on.
  await Notifications.setNotificationCategoryAsync(DOSE, [
    { identifier: TAKEN, buttonTitle: t('medicines.taken') },
    { identifier: SKIP, buttonTitle: t('medicines.skip') },
  ]);
  await Notifications.setNotificationCategoryAsync(REFILL, [
    { identifier: ORDER, buttonTitle: t('medicines.orderNow') },
  ]);
  // Last, because it always fails in Expo Go, which then uses a channel of its own.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: t('medicines.reminders'),
    importance: Notifications.AndroidImportance.HIGH,
    // Someone who hides private notifications on the lock screen does not see the medicine there.
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
  });
}

const ACTIONS: Record<string, Answer['action']> = {
  [TAKEN]: 'taken',
  [SKIP]: 'skipped',
  [ORDER]: 'order',
};

/** Passes on every answer, also the one that started the app. Returns how to stop. */
export function onReminderAnswered(listener: (answer: Answer) => void): () => void {
  const handle = ({ notification, actionIdentifier }: Notifications.NotificationResponse) => {
    const { identifier, content } = notification.request;
    const target = targetSchema.safeParse(content.data);
    if (!target.success) return;
    // Or the next start of the app would see it again.
    Notifications.clearLastNotificationResponse();
    void Notifications.dismissNotificationAsync(identifier).catch(() => undefined);
    listener({ target: target.data, action: ACTIONS[actionIdentifier] ?? 'open' });
  };
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  const first = Notifications.getLastNotificationResponse();
  if (first) handle(first);
  return () => subscription.remove();
}

/**
 * Sets exactly these reminders. Those that are already right are left alone, unless the phone has
 * started or stopped allowing exact times since: that changes nothing for reminders set before, or
 * even drops them.
 */
export async function setReminders(reminders: Reminder[]): Promise<void> {
  const isExact = (await Notifications.getExactAlarmPermissionsAsync()).granted;
  const wanted = new Map(reminders.map((reminder) => [reminder.id, reminder]));
  const current = await Notifications.getAllScheduledNotificationsAsync();
  for (const { identifier, content } of current) {
    const same = wanted.get(identifier);
    if (
      same &&
      same.title === content.title &&
      same.body === content.body &&
      content.data?.isExact === isExact
    ) {
      wanted.delete(identifier);
    } else {
      await Notifications.cancelScheduledNotificationAsync(identifier);
    }
  }
  for (const { id, at, title, body, target } of wanted.values()) {
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: {
        title,
        body,
        data: { ...target, isExact },
        sound: true,
        categoryIdentifier: target.kind === 'renew' ? undefined : target.kind,
      },
      trigger:
        at > Date.now()
          ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL }
          : { channelId: CHANNEL },
    });
  }
}

/** Takes a reminder away that was answered in the app, whether it has been shown or not. */
export async function removeReminder(id: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
  await Notifications.dismissNotificationAsync(id).catch(() => undefined);
}

/** For when nobody is signed in: reminders name people and their medicines. */
export async function removeAllReminders(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

/** With `late`, Android may show a reminder up to an hour after its time. */
export type Permission = 'granted' | 'late' | 'askable' | 'denied';

async function permissionOf({
  granted,
  canAskAgain,
}: Notifications.NotificationPermissionsStatus): Promise<Permission> {
  if (!granted) return canAskAgain ? 'askable' : 'denied';
  const exact = await Notifications.getExactAlarmPermissionsAsync();
  return !exact.granted && exact.canAskAgain ? 'late' : 'granted';
}

export async function readPermission(): Promise<Permission> {
  return permissionOf(await Notifications.getPermissionsAsync());
}

/** Shows the phone's own question. Once it was refused, only the phone's settings can allow it. */
export async function askPermission(): Promise<Permission> {
  return permissionOf(await Notifications.requestPermissionsAsync());
}

/** Opens the phone's setting for exact times, and answers when the patient comes back. */
export async function askExactTimes(): Promise<Permission> {
  await Notifications.requestExactAlarmPermissionsAsync();
  return readPermission();
}
