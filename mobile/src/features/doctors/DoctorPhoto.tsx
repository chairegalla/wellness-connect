import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/lib/theme';

type Props = { name: string; photoUrl: string | null; size: number };

/** The doctor's photo, or their initials when there is none or it does not load. */
export function DoctorPhoto({ name, photoUrl, size }: Props) {
  const [hasFailed, setHasFailed] = useState(false);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (photoUrl && !hasFailed) {
    return (
      <Image
        source={{ uri: photoUrl }}
        onError={() => setHasFailed(true)}
        style={shape}
        accessibilityIgnoresInvertColors
      />
    );
  }
  const initials = name
    .replace(/^Dr\.?\s+/i, '')
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .slice(0, 2)
    .join('');
  return (
    <View
      style={[styles.initials, shape]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={styles.text}>{initials}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  initials: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentBackground,
  },
  text: { fontSize: 18, fontWeight: '600', color: colors.accent },
});
