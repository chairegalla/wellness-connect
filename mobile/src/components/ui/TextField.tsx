import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, TOUCH_SIZE } from '@/lib/theme';

type Props = Omit<TextInputProps, 'style' | 'accessibilityLabel'> & {
  label: string;
  /** Fixed text before the input, such as a country code. */
  prefix?: string;
  error?: string;
  large?: boolean;
};

export function TextField({ label, prefix, error, large, ...input }: Props) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.box, error ? styles.boxError : null]}>
        {prefix ? <Text style={styles.prefix}>{prefix}</Text> : null}
        <TextInput
          {...input}
          accessibilityLabel={label}
          accessibilityHint={error}
          placeholderTextColor={colors.muted}
          style={[styles.input, large && styles.large]}
        />
      </View>
      <FieldError text={error} />
    </View>
  );
}

export function FieldError({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 15, fontWeight: '600', color: colors.text },
  box: {
    minHeight: TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  boxError: { borderColor: colors.danger },
  prefix: { fontSize: 16, color: colors.text, marginRight: 8 },
  input: { flex: 1, minHeight: TOUCH_SIZE, fontSize: 16, color: colors.text, paddingVertical: 8 },
  large: { fontSize: 24, letterSpacing: 8 },
  error: { fontSize: 14, color: colors.danger },
});
