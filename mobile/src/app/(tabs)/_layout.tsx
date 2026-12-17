import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import type { ComponentProps } from 'react';

type IconName = ComponentProps<typeof Ionicons>['name'];

const ACTIVE_COLOR = '#2f5fd0';
const INACTIVE_COLOR = '#6b7280';

// The five bottom tabs from design decision 2: Home, Appointments, Records, Pharmacy and Profile.
const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home-outline' },
  { name: 'appointments', title: 'Appointments', icon: 'calendar-outline' },
  { name: 'records', title: 'Records', icon: 'document-text-outline' },
  { name: 'pharmacy', title: 'Pharmacy', icon: 'medkit-outline' },
  { name: 'profile', title: 'Profile', icon: 'person-circle-outline' },
];

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: ACTIVE_COLOR,
        tabBarInactiveTintColor: INACTIVE_COLOR,
      }}
    >
      {TABS.map(({ name, title, icon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ focused, size }) => (
              <Ionicons name={icon} color={focused ? ACTIVE_COLOR : INACTIVE_COLOR} size={size} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
