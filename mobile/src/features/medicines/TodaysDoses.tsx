import type { Medication } from '@wellness/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Heading } from '@/components/ui/DetailRow';
import { formatTime } from '@/lib/dates';
import { colors, TOUCH_SIZE } from '@/lib/theme';
import { useSessionStore } from '@/store/session';
import { useDoseStatuses } from './medicinesApi';
import { answerDose } from './refreshReminders';
import { doseKey, doseTimesBetween, today, type DoseStatus } from './schedule';

const STATE_COLORS = { taken: colors.ok, skipped: colors.muted, missed: colors.danger };

/** Every dose of today with its answer. Nothing at all when there is none. */
export function TodaysDoses({ medicines }: { medicines: Medication[] }) {
  const { t } = useTranslation();
  const statuses = useDoseStatuses();
  const { from, to } = today(Date.now());
  const doses = medicines
    .flatMap((medicine) => doseTimesBetween(medicine, from, to).map((time) => ({ medicine, time })))
    .sort((a, b) => a.time - b.time);
  // Without the answers, a dose that was taken would look open.
  if (!statuses || doses.length === 0) return null;
  return (
    <View>
      <Heading>{t('medicines.today')}</Heading>
      {doses.map(({ medicine, time }) => (
        <DoseRow
          key={doseKey(medicine.id, time)}
          medicine={medicine}
          time={time}
          status={statuses.get(doseKey(medicine.id, time))}
        />
      ))}
    </View>
  );
}

type RowProps = { medicine: Medication; time: number; status: DoseStatus | undefined };

function DoseRow({ medicine, time, status }: RowProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const profileId = useSessionStore((state) => state.activeProfileId)!;
  const scheduledAt = new Date(time).toISOString();
  const dose = `${medicine.name}, ${formatTime(scheduledAt)}`;
  const answer = (next: 'taken' | 'skipped') =>
    void answerDose(queryClient, { profileId, medicationId: medicine.id, scheduledAt }, next);
  return (
    <View style={styles.row}>
      <View style={styles.texts} accessible>
        <Text style={styles.name}>{medicine.name}</Text>
        <Text style={styles.detail}>{`${formatTime(scheduledAt)} · ${medicine.dosage}`}</Text>
        {status ? (
          <Text style={[styles.state, { color: STATE_COLORS[status] }]}>
            {t(`medicines.statuses.${status}`)}
          </Text>
        ) : null}
      </View>
      {status !== 'taken' ? (
        <AnswerButton
          label={t('medicines.taken')}
          about={dose}
          isMain
          onPress={() => answer('taken')}
        />
      ) : null}
      {status === undefined ? (
        <AnswerButton label={t('medicines.skip')} about={dose} onPress={() => answer('skipped')} />
      ) : null}
    </View>
  );
}

type AnswerProps = { label: string; about: string; isMain?: boolean; onPress: () => void };

function AnswerButton({ label, about, isMain, onPress }: AnswerProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${about}`}
      onPress={onPress}
      style={({ pressed }) => [styles.button, isMain && styles.main, pressed && styles.pressed]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  texts: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  name: { fontSize: 16, lineHeight: 22, fontWeight: '600', color: colors.text },
  detail: { fontSize: 14, lineHeight: 20, color: colors.muted },
  state: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  button: {
    minHeight: TOUCH_SIZE,
    minWidth: TOUCH_SIZE,
    paddingHorizontal: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
  },
  main: { borderWidth: 1, borderColor: colors.accent },
  pressed: { opacity: 0.7 },
  buttonText: { fontSize: 16, fontWeight: '600', color: colors.accent },
});
