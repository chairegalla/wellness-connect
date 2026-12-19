import { StyleSheet, Text } from 'react-native';
import { colors } from '@/lib/theme';

type Props = { tone: 'info' | 'danger'; text: string };

/** A message about the whole screen, read aloud by screen readers when it appears. */
export function Notice({ tone, text }: Props) {
  const isDanger = tone === 'danger';
  return (
    <Text
      accessibilityRole={isDanger ? 'alert' : 'text'}
      accessibilityLiveRegion={isDanger ? 'assertive' : 'polite'}
      style={[styles.notice, isDanger ? styles.danger : styles.info]}
    >
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  notice: { fontSize: 15, lineHeight: 21, padding: 12, borderRadius: 10, overflow: 'hidden' },
  info: { backgroundColor: colors.accentBackground, color: colors.text },
  danger: { backgroundColor: colors.dangerBackground, color: colors.danger },
});
