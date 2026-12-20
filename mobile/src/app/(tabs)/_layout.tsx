import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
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

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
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
            tabBarIcon: ({ focused, size }) => (
              <Ionicons name={icon} color={focused ? colors.accent : colors.muted} size={size} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
});
