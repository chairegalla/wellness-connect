import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, TOUCH_SIZE } from '@/lib/theme';

type Props<Value> = {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
};

/** Options of different lengths, of which one can be chosen. They wrap onto more lines. */
export function Chips<Value extends string | undefined>({
  label,
  options,
  value,
  onChange,
}: Props<Value>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={option.value ?? ''}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked }}
              onPress={() => onChange(option.value)}
              style={[styles.chip, checked && styles.checked]}
            >
              <Text style={[styles.text, checked && styles.checkedText]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: TOUCH_SIZE,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 24,
  },
  checked: { borderColor: colors.accent, backgroundColor: colors.accentBackground },
  text: { fontSize: 16, color: colors.text },
  checkedText: { color: colors.accent, fontWeight: '600' },
});
