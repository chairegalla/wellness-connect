import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/lib/theme';

/** A heading for a part of a screen. */
export function Heading({ children }: { children: string }) {
  return (
    <Text style={styles.heading} accessibilityRole="header">
      {children}
    </Text>
  );
}

/** One fact with its name above it, read out together. */
export function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} accessible>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 18, fontWeight: '700', color: colors.text },
  row: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  label: { fontSize: 14, color: colors.muted },
  value: { fontSize: 16, lineHeight: 22, color: colors.text },
});
