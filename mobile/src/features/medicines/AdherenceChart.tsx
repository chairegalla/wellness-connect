import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Heading } from '@/components/ui/DetailRow';
import { formatDate } from '@/lib/dates';
import { colors } from '@/lib/theme';
import type { Adherence } from './schedule';

const HEIGHT = 56;

/** One column for each of the last 30 days: full when every dose of that day was taken. */
export function AdherenceChart({ adherence }: { adherence: Adherence }) {
  const { t } = useTranslation();
  const { taken, total, percent, days } = adherence;
  const summary = t('medicines.adherence', { percent, taken, total });
  return (
    <View>
      <Heading>{t('medicines.last30Days')}</Heading>
      <Text style={styles.summary}>{summary}</Text>
      <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.chart}>
        {days.map((entry) => (
          <View key={entry.day} style={[styles.day, entry.total > 0 && styles.due]}>
            <View
              style={[
                styles.taken,
                { height: entry.total ? (entry.taken / entry.total) * HEIGHT : 0 },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={styles.ends}>
        <Text style={styles.note}>{formatDate(days[0]!.day)}</Text>
        <Text style={styles.note}>{t('common.today')}</Text>
      </View>
      <Text style={styles.note}>{t('medicines.chartNote')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { fontSize: 16, lineHeight: 23, color: colors.text, marginBottom: 8 },
  chart: { flexDirection: 'row', height: HEIGHT, gap: 2 },
  day: { flex: 1, justifyContent: 'flex-end', borderRadius: 2, overflow: 'hidden' },
  due: { backgroundColor: colors.disabled },
  taken: { backgroundColor: colors.accent, borderRadius: 2 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  note: { fontSize: 14, lineHeight: 20, color: colors.muted },
});
