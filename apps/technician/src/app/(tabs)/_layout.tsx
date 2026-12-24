import { t } from '@eze/client';
import { Tabs } from 'expo-router';
import { Icon, UI } from '@/lib/ui';

/** Bottom tabs, like the old provider app's menu: Home, My jobs, Earnings (old "My transactions"), Profile. */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: UI.forest,
        tabBarInactiveTintColor: UI.muted,
        tabBarStyle: { backgroundColor: UI.surface, borderTopColor: UI.line },
        headerShown: false,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('Home'), tabBarIcon: ({ color }) => <Icon name="home-outline" color={String(color)} /> }} />
      <Tabs.Screen name="jobs" options={{ title: t('My jobs'), tabBarIcon: ({ color }) => <Icon name="briefcase-outline" color={String(color)} /> }} />
      <Tabs.Screen name="earnings" options={{ title: t('Earnings'), tabBarIcon: ({ color }) => <Icon name="bar-chart-outline" color={String(color)} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('Profile'), tabBarIcon: ({ color }) => <Icon name="person-outline" color={String(color)} /> }} />
    </Tabs>
  );
}
