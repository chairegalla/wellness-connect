import Ionicons from '@expo/vector-icons/Ionicons';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Segmented } from '@/components/ui/Segmented';
import { formatClock } from '@/lib/dates';
import { colors, TOUCH_SIZE } from '@/lib/theme';
import { MAX_TIMES } from './medicineForm';

/** Where to start from. Each time can be changed afterwards. */
const PRESETS: Record<string, string[]> = {
  once: ['08:00'],
  twice: ['08:00', '20:00'],
  thrice: ['08:00', '14:00', '20:00'],
  needed: [],
};

type Props = { value: string[]; onChange: (times: string[]) => void };

/** How often a medicine is taken, and at what times to remind of it. */
export function TimesField({ value, onChange }: Props) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  const preset = Object.keys(PRESETS).find((name) => PRESETS[name]!.length === value.length);

  const replace = (old: string | null, time: string) =>
    onChange([...new Set([...value.filter((entry) => entry !== old), time])].sort());
  const pick = (old: string | null) => {
    if (Platform.OS !== 'android') return setEditing(old ?? '12:00');
    DateTimePickerAndroid.open({
      mode: 'time',
      value: toDate(old ?? '12:00'),
      onChange: ({ type }, date) => {
        if (type === 'set' && date) replace(old, toClock(date));
      },
    });
  };

  return (
    <>
      <Segmented
        label={t('editMedicine.howOften')}
        columns={2}
        options={Object.keys(PRESETS).map((name) => ({
          value: name,
          label: t(`editMedicine.presets.${name}`),
        }))}
        value={preset}
        onChange={(name) => onChange(PRESETS[name]!)}
      />
      {value.map((time) => (
        <View key={time} style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('editMedicine.changeTime', { time: formatClock(time) })}
            onPress={() => pick(time)}
            style={styles.time}
          >
            <Text style={styles.timeText}>{formatClock(time)}</Text>
          </Pressable>
          {value.length > 1 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('editMedicine.removeTime', { time: formatClock(time) })}
              onPress={() => onChange(value.filter((entry) => entry !== time))}
              style={styles.remove}
            >
              <Ionicons name="close" size={24} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      ))}
      {editing && Platform.OS !== 'android' ? (
        <DateTimePicker
          mode="time"
          display="spinner"
          value={toDate(editing)}
          onChange={(_event, date) => {
            if (!date) return;
            replace(editing, toClock(date));
            setEditing(toClock(date));
          }}
        />
      ) : null}
      {value.length > 0 && value.length < MAX_TIMES ? (
        <Button variant="link" label={t('editMedicine.addTime')} onPress={() => pick(null)} />
      ) : null}
    </>
  );
}

// The picker shows the phone's own clock, so the date is only a carrier of the hours and minutes.
function toDate(time: string): Date {
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(2000, 0, 1, hours, minutes);
}

function toClock(date: Date): string {
  return [date.getHours(), date.getMinutes()]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  time: {
    flex: 1,
    minHeight: TOUCH_SIZE,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
  },
  timeText: { fontSize: 16, color: colors.text },
  remove: {
    width: TOUCH_SIZE,
    height: TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
