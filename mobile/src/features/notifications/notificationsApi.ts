import {
  notificationPageSchema,
  pushPreferencesSchema,
  unreadCountSchema,
  type AppNotification,
  type NotificationPage,
  type PushPreferences,
} from '@wellness/contracts';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { switchProfile } from '@/features/family/familyApi';
import { profileKey } from '@/features/profile/profileQuery';
import { apiRequest } from '@/lib/api';
import { screenOf } from './screenOf';

const PATH = '/v1/notifications';
const INBOX_KEY = ['notifications'];
const PREFERENCES_KEY = ['notification-preferences'];

/** The inbox of the signed-in account, about everyone in it. */
export function useInbox() {
  return useInfiniteQuery({
    queryKey: INBOX_KEY,
    queryFn: ({ pageParam }) =>
      apiRequest(pageParam ? `${PATH}?before=${pageParam}` : PATH, notificationPageSchema),
    initialPageParam: null as string | null,
    getNextPageParam: ({ nextBefore }) => nextBefore,
  });
}

/** One message, or one with everything older. */
type ReadTarget = { id: string } | { upTo: string };

export function useMarkRead() {
  const queryClient = useQueryClient();
  const change = (update: (page: NotificationPage) => NotificationPage) =>
    queryClient.setQueryData<InfiniteData<NotificationPage>>(
      INBOX_KEY,
      (data) => data && { ...data, pages: data.pages.map(update) },
    );
  return useMutation({
    mutationFn: (body: ReadTarget) =>
      apiRequest(`${PATH}/read`, unreadCountSchema, { method: 'POST', body }),
    onMutate: (target) => {
      // IDs grow with time.
      const isMeant = ({ id }: AppNotification) =>
        'id' in target ? id === target.id : id <= target.upTo;
      change((page) => ({
        ...page,
        notifications: page.notifications.map((item) =>
          isMeant(item) ? { ...item, isRead: true } : item,
        ),
      }));
    },
    onSuccess: ({ unreadCount }) => change((page) => ({ ...page, unreadCount })),
    onError: () => queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
  });
}

/** Shows what a message is about, after switching to the person it is about. */
export function useOpenNotification() {
  const queryClient = useQueryClient();
  const router = useRouter();

  return useMutation({
    mutationFn: async ({ deepLink, profileId }: AppNotification) => {
      const screen = screenOf(deepLink);
      if (!screen) return;
      if (profileId) {
        await switchProfile(queryClient, profileId);
        // The message may be newer than what was loaded about this person.
        void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
      }
      router.push(screen);
    },
  });
}

export function usePushPreferences() {
  return useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: () => apiRequest('/v1/notification-preferences', pushPreferencesSchema),
  });
}

export function useSetPushPreference() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<PushPreferences>) =>
      apiRequest('/v1/notification-preferences', pushPreferencesSchema, {
        method: 'PATCH',
        body: changes,
      }),
    onSuccess: (saved) => queryClient.setQueryData(PREFERENCES_KEY, saved),
    // The answer may have been lost after the change was saved.
    onError: () => queryClient.invalidateQueries({ queryKey: PREFERENCES_KEY }),
  });
}
