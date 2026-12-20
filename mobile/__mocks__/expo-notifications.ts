import type * as Notifications from 'expo-notifications';

/** Stands in for the phone's reminders in every test. */
type Request = Notifications.NotificationRequestInput & { identifier: string };
export const scheduled = new Map<string, Request>();
/** Those that were shown at once. */
export const shown: Request[] = [];
export const permission = { granted: true, canAskAgain: true };
export const exactTimes = { granted: true, canAskAgain: true };
let listener: ((response: Notifications.NotificationResponse) => void) | undefined;

/** The patient taps a reminder, or one of its buttons. */
export function answer(data: unknown, actionIdentifier = DEFAULT_ACTION_IDENTIFIER) {
  const notification = { request: { identifier: 'answered', content: { data } } };
  listener?.({ notification, actionIdentifier } as unknown as Notifications.NotificationResponse);
}

export function reset() {
  scheduled.clear();
  shown.length = 0;
  Object.assign(permission, { granted: true, canAskAgain: true });
  Object.assign(exactTimes, { granted: true, canAskAgain: true });
}

export const DEFAULT_ACTION_IDENTIFIER = 'default';
export const AndroidImportance = { HIGH: 6 };
export const AndroidNotificationVisibility = { PRIVATE: 2 };
export const SchedulableTriggerInputTypes = { DATE: 'date' };

export const setNotificationHandler = jest.fn();
export const setNotificationChannelAsync = jest.fn(async () => null);
export const setNotificationCategoryAsync = jest.fn(async () => undefined);
export const clearLastNotificationResponse = jest.fn();
export const getLastNotificationResponse = jest.fn(() => null);
export const addNotificationResponseReceivedListener = jest.fn((next: typeof listener) => {
  listener = next;
  return { remove: () => (listener = undefined) };
});
export const getAllScheduledNotificationsAsync = jest.fn(async () => [...scheduled.values()]);
export const scheduleNotificationAsync = jest.fn(async (request: Request) => {
  if (request.trigger && 'date' in request.trigger) scheduled.set(request.identifier, request);
  else shown.push(request);
  return request.identifier;
});
export const cancelScheduledNotificationAsync = jest.fn(async (id: string) => {
  scheduled.delete(id);
});
export const cancelAllScheduledNotificationsAsync = jest.fn(async () => scheduled.clear());
export const dismissNotificationAsync = jest.fn(async () => undefined);
export const dismissAllNotificationsAsync = jest.fn(async () => undefined);
export const getPermissionsAsync = jest.fn(async () => permission);
export const requestPermissionsAsync = jest.fn(async () => {
  if (permission.canAskAgain) permission.granted = true;
  return permission;
});
export const getExactAlarmPermissionsAsync = jest.fn(async () => exactTimes);
export const requestExactAlarmPermissionsAsync = jest.fn(async () => {
  exactTimes.granted = true;
  return exactTimes;
});
