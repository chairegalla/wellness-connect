import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, TOUCH_SIZE } from '@/lib/theme';
import { useSessionStore } from '@/store/session';

/** In the header of every tab: shows whose data is open, and leads to the list to switch. */
export function SwitchButton() {
  const { t } = useTranslation();
  const router = useRouter();
  const member = useSessionStore((state) => state.activeMember);
  const firstName = member?.fullName.split(' ')[0];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('family.switchFrom', { name: member?.fullName ?? t('family.you') })}
      onPress={() => router.push('/switch-profile')}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Text style={styles.name} numberOfLines={1}>
        {firstName ?? t('family.you')}
      </Text>
      <Ionicons name="chevron-down" size={18} color={colors.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_SIZE,
    maxWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
  },
  pressed: { opacity: 0.7 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: '600', color: colors.accent },
});
