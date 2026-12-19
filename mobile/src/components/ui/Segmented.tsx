import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, TOUCH_SIZE } from '@/lib/theme';
import { FieldError } from './TextField';

type Props<Value extends string> = {
  label: string;
  options: { value: Value; label: string }[];
  value: Value | undefined;
  onChange: (value: Value) => void;
  error?: string;
  /** Breaks the options into rows of this many. Without it they share one row. */
  columns?: number;
};

/** A few short options side by side, of which one can be chosen. */
export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
  error,
  columns,
}: Props<Value>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ checked }}
              onPress={() => onChange(option.value)}
              style={[
                styles.option,
                columns ? { flexBasis: `${Math.floor(100 / columns) - 4}%` } : null,
                checked && styles.checked,
              ]}
            >
              <Text style={[styles.optionText, checked && styles.checkedText]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <FieldError text={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    flexGrow: 1,
    flexBasis: 0,
    minHeight: TOUCH_SIZE,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checked: { borderColor: colors.accent, backgroundColor: colors.accentBackground },
  optionText: { fontSize: 16, color: colors.text },
  checkedText: { color: colors.accent, fontWeight: '600' },
});
