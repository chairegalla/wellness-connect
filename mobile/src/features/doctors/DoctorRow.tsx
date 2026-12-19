import type { DoctorSearchResult } from '@wellness/contracts';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatSlotTime } from '@/lib/dates';
import { colors } from '@/lib/theme';
import { DoctorPhoto } from './DoctorPhoto';
import { shortBranchName } from './filters';

type Props = { doctor: DoctorSearchResult['doctors'][number]; onPress: () => void };

export function DoctorRow({ doctor, onPress }: Props) {
  const { t } = useTranslation();
  const { name, specialty, qualifications, branches, nextSlot } = doctor;
  const details = `${specialty} · ${qualifications.join(', ')}`;
  const places = branches.map((branch) => shortBranchName(branch.name)).join(', ');
  const next = nextSlot
    ? t('doctors.nextSlot', {
        time: formatSlotTime(t, nextSlot.startsAt),
        mode: t(`doctors.modes.${nextSlot.mode}`),
      })
    : t('doctors.noSlot');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, details, places, next].join('. ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <DoctorPhoto name={name} photoUrl={doctor.photoUrl} size={52} />
      <View style={styles.texts}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.detail}>{details}</Text>
        <Text style={styles.detail}>{places}</Text>
        <Text style={[styles.next, !nextSlot && styles.none]}>{next}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pressed: { opacity: 0.7 },
  texts: { flex: 1, gap: 2 },
  name: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
  detail: { fontSize: 14, lineHeight: 20, color: colors.muted },
  next: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: colors.ok },
  none: { color: colors.muted },
});
