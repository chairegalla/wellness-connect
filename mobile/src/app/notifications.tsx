import type { AppNotification } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { QueryStatus } from '@/components/QueryStatus';
import { Button } from '@/components/ui/Button';
import { Heading } from '@/components/ui/DetailRow';
import { Notice } from '@/components/ui/Notice';
import { Body, Screen } from '@/components/ui/Screen';
import { errorText } from '@/features/auth/errorText';
import {
  useInbox,
  useMarkRead,
  useOpenNotification,
} from '@/features/notifications/notificationsApi';
import { formatDateTime, formatTime, hospitalDay } from '@/lib/dates';
import { colors } from '@/lib/theme';
import { useRefetchOnFocus } from '@/lib/useRefetchOnFocus';

export default function NotificationsScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const inbox = useInbox();
  useRefetchOnFocus(inbox.refetch);
  return (
    <Screen
      footer={
        <Button
          variant="link"
          label={t('inbox.settings')}
          onPress={() => router.push('/notification-settings')}
        />
      }
    >
      {inbox.data ? (
        <>
          <Messages
            messages={inbox.data.pages.flatMap((page) => page.notifications)}
            hasUnread={(inbox.data.pages[0]?.unreadCount ?? 0) > 0}
          />
          {inbox.isFetchNextPageError ? (
            <Notice tone="danger" text={errorText(t, inbox.error)} />
          ) : null}
          {inbox.hasNextPage ? (
            <Button
              variant="secondary"
              label={t('inbox.older')}
              onPress={() => void inbox.fetchNextPage()}
              busy={inbox.isFetchingNextPage}
            />
          ) : null}
        </>
      ) : (
        <QueryStatus query={inbox} />
      )}
      <Body muted>{t('inbox.kept')}</Body>
    </Screen>
  );
}

type MessagesProps = { messages: AppNotification[]; hasUnread: boolean };

function Messages({ messages, hasUnread }: MessagesProps) {
  const { t } = useTranslation();
  const markRead = useMarkRead();
  const open = useOpenNotification();
  const newest = messages[0];
  if (!newest) return <Body>{t('inbox.none')}</Body>;

  const today = hospitalDay(new Date());
  const isToday = ({ createdAt }: AppNotification) => hospitalDay(createdAt) === today;
  const groups = [
    { title: t('inbox.today'), items: messages.filter(isToday) },
    { title: t('inbox.earlier'), items: messages.filter((item) => !isToday(item)) },
  ];
  const choose = (message: AppNotification) => {
    if (open.isPending) return;
    if (!message.isRead) markRead.mutate({ id: message.id });
    open.mutate(message);
  };
  return (
    <>
      {open.error ? <Notice tone="danger" text={errorText(t, open.error)} /> : null}
      {hasUnread ? (
        <Button
          variant="secondary"
          label={t('inbox.markAllRead')}
          onPress={() => markRead.mutate({ upTo: newest.id })}
          busy={markRead.isPending && 'upTo' in markRead.variables}
        />
      ) : null}
      {groups.map(({ title, items }) =>
        items.length ? (
          <View key={title}>
            <Heading>{title}</Heading>
            {items.map((item) => (
              <Message key={item.id} message={item} onPress={() => choose(item)} />
            ))}
          </View>
        ) : null,
      )}
    </>
  );
}

function Message({ message, onPress }: { message: AppNotification; onPress: () => void }) {
  const { t } = useTranslation();
  const { title, body, createdAt, isRead } = message;
  const isToday = hospitalDay(createdAt) === hospitalDay(new Date());
  const time = isToday ? formatTime(createdAt) : formatDateTime(createdAt);
  const news = isRead ? null : t('inbox.new');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[news, title, body, time].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={[styles.title, !isRead && styles.unread]}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      <Text style={styles.time}>
        {news ? <Text style={styles.new}>{`${news} · `}</Text> : null}
        {time}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    gap: 2,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: { opacity: 0.7 },
  title: { fontSize: 16, lineHeight: 22, color: colors.text },
  unread: { fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 21, color: colors.text },
  time: { fontSize: 14, lineHeight: 20, color: colors.muted },
  new: { fontWeight: '700', color: colors.accent },
});
