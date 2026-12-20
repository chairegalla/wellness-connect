import type { Appointment } from '@wellness/contracts';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Text } from 'react-native';
import { formatDateTime, formatSlotTime } from '@/lib/dates';
import { colors } from '@/lib/theme';
import { describePlace, doctorName } from './describe';

type Props = { appointment: Appointment; isPast?: boolean };

export function AppointmentRow({ appointment, isPast }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const { appointmentId, status, mode, startsAt, branch, doctor } = appointment;
  const name = doctorName(t, appointment);
  const time = isPast ? formatDateTime(startsAt) : formatSlotTime(t, startsAt);
  const place = describePlace(t, mode, branch);
  // "Confirmed" would be wrong for a visit that is over but not closed at the hospital.
  const state = isPast && status === 'confirmed' ? null : t(`appointments.statuses.${status}`);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[time, name, doctor?.specialty, place, state].filter(Boolean).join('. ')}
      onPress={() => router.push({ pathname: '/appointment', params: { id: appointmentId } })}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <Text style={styles.time}>{time}</Text>
      <Text style={styles.name}>{doctor ? `${name} · ${doctor.specialty}` : name}</Text>
      <Text style={styles.detail}>{place}</Text>
      {state ? (
        <Text style={[styles.state, isPast ? styles.detail : styles.active]}>{state}</Text>
      ) : null}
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
  time: { fontSize: 17, lineHeight: 24, fontWeight: '600', color: colors.text },
  name: { fontSize: 15, lineHeight: 22, color: colors.text },
  detail: { fontSize: 14, lineHeight: 20, color: colors.muted },
  state: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  active: { color: colors.ok },
});
