import { t } from '@eze/client';
import { Tabs } from 'expo-router';
import { Icon, UI } from '@/lib/ui';

/** Bottom tabs: Home (book help), My jobs (requests and receipts), Ask Eze (AI quick tips), Account. */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: UI.greenDark,
        tabBarInactiveTintColor: UI.muted,
        tabBarStyle: { backgroundColor: UI.surface, borderTopColor: UI.line },
        headerStyle: { backgroundColor: UI.background },
        headerShadowVisible: false,
        headerTintColor: UI.ink,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('Home'), headerShown: false, tabBarIcon: ({ color }) => <Icon name="home-outline" color={String(color)} /> }} />
      <Tabs.Screen name="jobs" options={{ title: t('My jobs'), headerShown: false, tabBarIcon: ({ color }) => <Icon name="briefcase-outline" color={String(color)} /> }} />
      <Tabs.Screen name="ask" options={{ title: t('Ask Eze'), tabBarIcon: ({ color }) => <Icon name="sparkles-outline" color={String(color)} /> }} />
      <Tabs.Screen name="account" options={{ title: t('Account'), headerShown: false, tabBarIcon: ({ color }) => <Icon name="person-circle-outline" color={String(color)} /> }} />
    </Tabs>
  );
}
