import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsOnline } from '@/lib/network';
import { colors } from '@/lib/theme';

/** Says below every screen that the phone has no connection. */
export function WithOfflineBanner({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const isOnline = useIsOnline();
  return (
    <>
      {/* The banner stays clear of the phone's own bar instead of the screen above it. */}
      <SafeAreaInsetsContext.Provider value={isOnline ? insets : { ...insets, bottom: 0 }}>
        {children}
      </SafeAreaInsetsContext.Provider>
      {isOnline ? null : (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[styles.banner, { paddingBottom: 10 + insets.bottom }]}
        >
          <Text style={styles.text}>{t('offline.banner')}</Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: colors.text, paddingTop: 10, paddingHorizontal: 20 },
  text: { fontSize: 15, lineHeight: 21, color: colors.background, textAlign: 'center' },
});
