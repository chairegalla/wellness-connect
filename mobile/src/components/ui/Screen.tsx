import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '@/lib/theme';

type Props = {
  children: ReactNode;
  /** Kept at the bottom of the screen when there is room. */
  footer?: ReactNode;
  /** For screens without a header bar. */
  padTop?: boolean;
};

/** A scrolling page for forms that stays clear of the keyboard and the phone's own bars. */
export function Screen({ children, footer, padTop }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.fill} behavior="padding">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: 20 + (padTop ? insets.top : 0), paddingBottom: 20 + insets.bottom },
        ]}
      >
        <View style={styles.body}>{children}</View>
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Title({ children }: { children: string }) {
  return (
    <Text style={styles.title} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Body({ children, muted }: { children: string; muted?: boolean }) {
  return <Text style={[styles.text, muted && styles.muted]}>{children}</Text>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, paddingHorizontal: 20, gap: 24 },
  body: { flexGrow: 1, gap: 16 },
  footer: { gap: 8 },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  text: { fontSize: 15, lineHeight: 22, color: colors.text },
  muted: { color: colors.muted },
});
