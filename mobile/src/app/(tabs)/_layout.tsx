import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, Text, View, type ColorValue } from 'react-native';
import { useFeature } from '@/features/app-config/appConfigStore';
import { ProfileBanner } from '@/features/family/ProfileBanner';
import { SwitchButton } from '@/features/family/SwitchButton';
import { InboxButton } from '@/features/notifications/InboxButton';
import { colors } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];
type TabKey = 'home' | 'appointments' | 'records' | 'pharmacy' | 'profile';

// The five bottom tabs from design decision 2: Home, Appointments, Records, Pharmacy and Profile.
const TABS: { name: string; key: TabKey; icon: IconName }[] = [
  { name: 'index', key: 'home', icon: 'home-outline' },
  { name: 'appointments', key: 'appointments', icon: 'calendar-outline' },
  { name: 'records', key: 'records', icon: 'document-text-outline' },
  { name: 'pharmacy', key: 'pharmacy', icon: 'medkit-outline' },
  { name: 'profile', key: 'profile', icon: 'person-circle-outline' },
];

export default function TabLayout() {
  const { t } = useTranslation();
  const isOn: Partial<Record<TabKey, boolean>> = {
    records: useFeature('records'),
    pharmacy: useFeature('pharmacy'),
  };

  const shown = TABS.filter(({ key }) => isOn[key] !== false);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarItemStyle: styles.tab,
        headerRight: () => (
          <View style={styles.header}>
            <InboxButton />
            <SwitchButton />
          </View>
        ),
      }}
      screenLayout={({ children }) => (
        <View style={styles.screen}>
          <ProfileBanner />
          {children}
        </View>
      )}
    >
      {TABS.map(({ name, key, icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title: t(`tabs.${key}`),
            // Null takes it out of the bar.
            href: isOn[key] === false ? null : undefined,
            // VoiceOver does not say this by itself when the name is not plain text. TalkBack does.
            tabBarAccessibilityLabel:
              Platform.OS === 'ios'
                ? t('tabs.position', {
                    name: t(`tabs.${key}`),
                    current: shown.findIndex((tab) => tab.key === key) + 1,
                    total: shown.length,
                  })
                : undefined,
            tabBarLabel: ({ color }) => <TabLabel text={t(`tabs.${key}`)} color={color} />,
            tabBarIcon: ({ focused, size }) => (
              <Ionicons name={icon} color={focused ? colors.accent : colors.muted} size={size} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

/**
 * Five names share the width of the phone, so they cannot grow as far as other text: up to this
 * size, or less when a name would not fit. The name of the open tab is also at the top of the screen, in the full size.
 */
const MAX_LABEL_SCALE = 1.3;

function TabLabel({ text, color }: { text: string; color: ColorValue }) {
  return (
    /* eslint-disable no-restricted-syntax */
    <Text
      style={[styles.label, { color }]}
      maxFontSizeMultiplier={MAX_LABEL_SCALE}
      numberOfLines={1}
      adjustsFontSizeToFit
    >
      {text}
    </Text>
    /* eslint-enable no-restricted-syntax */
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  tab: { paddingHorizontal: 2 },
  label: { alignSelf: 'stretch', fontSize: 10, textAlign: 'center' },
  header: { flexDirection: 'row', alignItems: 'center' },
});
