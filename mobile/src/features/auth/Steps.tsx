import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/lib/theme';

const STEPS = ['mobile', 'details', 'consent'] as const;

/** Shows how far registration has got. */
export function Steps({ current }: { current: (typeof STEPS)[number] }) {
  const { t } = useTranslation();
  const index = STEPS.indexOf(current);
  const text = t('steps.progress', {
    current: index + 1,
    total: STEPS.length,
    name: t(`steps.${current}`),
  });
  return (
    <View accessible accessibilityLabel={text} style={styles.container}>
      <View style={styles.bars}>
        {STEPS.map((step, position) => (
          <View key={step} style={[styles.bar, position <= index && styles.done]} />
        ))}
      </View>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 6 },
  bars: { flexDirection: 'row', gap: 6 },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.disabled },
  done: { backgroundColor: colors.accent },
  text: { fontSize: 14, color: colors.muted },
});
