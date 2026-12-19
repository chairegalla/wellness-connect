import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, TOUCH_SIZE } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Props = {
  kind: 'checkbox' | 'radio';
  label: string;
  description?: string;
  checked: boolean;
  onPress: () => void;
};

const ICONS: Record<Props['kind'], [on: IconName, off: IconName]> = {
  checkbox: ['checkbox', 'square-outline'],
  radio: ['radio-button-on', 'radio-button-off'],
};

/** One tick box, or one option of a list where only one can be chosen. */
export function Choice({ kind, label, description, checked, onPress }: Props) {
  const [on, off] = ICONS[kind];
  return (
    <Pressable
      accessibilityRole={kind}
      accessibilityLabel={description ? `${label}, ${description}` : label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={styles.row}
    >
      <Ionicons
        name={checked ? on : off}
        size={24}
        color={checked ? colors.accent : colors.muted}
      />
      <View style={styles.texts}>
        <Text style={styles.label}>{label}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  texts: { flex: 1 },
  label: { fontSize: 16, lineHeight: 22, color: colors.text },
  description: { fontSize: 14, color: colors.muted },
});
