import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '@/lib/theme';

type Props = {
  title: string;
  /** Lines below the title. */
  details: (string | null | undefined)[];
  /** A status at the end, such as "Pending". */
  state?: string | null;
  tone?: 'ok' | 'danger' | 'muted';
  onPress: () => void;
};

/** One item of a list that opens its own screen, read out as one sentence. */
export function ListRow({ title, details, state, tone = 'muted', onPress }: Props) {
  const lines = details.filter((line): line is string => Boolean(line));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, ...lines, state].filter(Boolean).join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={styles.title}>{title}</Text>
      {lines.map((line) => (
        <Text key={line} style={styles.detail}>
          {line}
        </Text>
      ))}
      {state ? <Text style={[styles.state, { color: colors[tone] }]}>{state}</Text> : null}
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
  title: { fontSize: 16, lineHeight: 23, fontWeight: '600', color: colors.text },
  detail: { fontSize: 14, lineHeight: 20, color: colors.muted },
  state: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
