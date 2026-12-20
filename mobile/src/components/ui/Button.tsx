import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { useIsOnline } from '@/lib/network';
import { colors, TOUCH_SIZE } from '@/lib/theme';

type Props = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'link';
  disabled?: boolean;
  /**
   * Shows progress and ignores further taps. A button that has it sends something, so it is off
   * without a connection, unless it `worksOffline`.
   */
  busy?: boolean;
  worksOffline?: boolean;
  hint?: string;
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled: isDisabled,
  busy,
  worksOffline,
  hint,
}: Props) {
  const isOnline = useIsOnline();
  const disabled = isDisabled || (busy === false && !isOnline && !worksOffline);
  const isOff = Boolean(disabled || busy);
  const isFilled = variant === 'primary';
  const color = isFilled ? colors.background : variant === 'danger' ? colors.danger : colors.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: isOff, busy: Boolean(busy) }}
      disabled={isOff}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variant !== 'link' && { borderWidth: 1, borderColor: disabled ? colors.disabled : color },
        isFilled && { backgroundColor: colors.accent, borderColor: colors.accent },
        isFilled && disabled && { backgroundColor: colors.disabled, borderColor: colors.disabled },
        pressed && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <Text style={[styles.label, { color: disabled ? colors.muted : color }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: TOUCH_SIZE,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.7 },
  label: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
