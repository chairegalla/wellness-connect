import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/lib/theme';

type Props = {
  title: string;
  description: string;
};

/** Temporary screen body used until each tab's capability is built. */
export function PlaceholderScreen({ title, description }: Props) {
  return (
    <View style={styles.container} accessibilityRole="summary">
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.description}>{description}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: colors.background,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 8,
  },
  description: {
    fontSize: 15,
    color: colors.muted,
    textAlign: 'center',
  },
});
