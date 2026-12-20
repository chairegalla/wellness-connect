import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, TOUCH_SIZE } from '@/lib/theme';
import { useInbox } from './notificationsApi';

const MOST_SHOWN = 99;

/** In the header of every tab, with the number of unread messages. */
export function InboxButton() {
  const { t } = useTranslation();
  const router = useRouter();
  const unread = useInbox().data?.pages[0]?.unreadCount ?? 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={unread ? t('inbox.openUnread', { count: unread }) : t('inbox.open')}
      onPress={() => router.push('/notifications')}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Ionicons name="notifications-outline" size={24} color={colors.accent} />
      {unread ? (
        <Text style={styles.count}>{unread > MOST_SHOWN ? `${MOST_SHOWN}+` : unread}</Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: TOUCH_SIZE,
    minHeight: TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  pressed: { opacity: 0.7 },
  count: { fontSize: 15, fontWeight: '700', color: colors.danger },
});
