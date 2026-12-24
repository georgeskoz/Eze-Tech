import type { LegalDocument, MyProfile } from '@eze/client';
import { i18n, t } from '@eze/client';
import { type Href, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { unregisterPush } from '@/lib/push';
import { api, supabase } from '@/lib/supabase';
import { Avatar, Icon, type IconName, UI } from '@/lib/ui';

/** The menu behind the ☰ button on Home (like the 2019 app): the main screens, contact, legal documents and sign out. */
export function SideMenu({ open, onClose, me }: { open: boolean; onClose: () => void; me: MyProfile | null }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [docs, setDocs] = useState<LegalDocument[]>([]);

  useEffect(() => {
    if (open) api.legal.current('customer', i18n.get()).then(setDocs).catch(() => {});
  }, [open]);

  const go = (href: Href) => {
    onClose();
    router.navigate(href);
  };
  const row = (icon: IconName, label: string, onPress: () => void, look?: 'current' | 'danger') => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: look === 'current' }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 16, padding: 14, borderRadius: UI.radius,
        backgroundColor: look === 'current' || pressed ? UI.mint : 'transparent',
      })}
    >
      <Icon name={icon} color={look === 'danger' ? UI.danger : look === 'current' ? UI.forest : UI.ink} />
      <Text style={{ fontSize: 17, fontWeight: '700', color: look === 'danger' ? UI.danger : look === 'current' ? UI.forest : UI.ink }}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: 'rgba(20,48,27,0.5)' }}>
        <View accessibilityViewIsModal style={{ width: Math.min(width * 0.81, 360), backgroundColor: UI.surface }}>
          <View style={{ backgroundColor: UI.forest, paddingTop: insets.top + 20, paddingHorizontal: 22, paddingBottom: 20, gap: 4 }}>
            <Avatar name={me?.full_name} size={62} />
            {me?.full_name ? <Text style={{ fontSize: 20, fontWeight: '800', color: '#fff', marginTop: 10 }}>{me.full_name}</Text> : null}
            {me?.email || me?.phone ? <Text style={{ fontSize: 14, color: UI.onForest }}>{me.email ?? me.phone}</Text> : null}
          </View>
          <ScrollView contentContainerStyle={{ padding: 12, gap: 2, paddingBottom: insets.bottom + 20 }}>
            {row('home-outline', t('Home'), onClose, 'current')}
            {row('cube-outline', t('Send a package'), () => go('/send'))}
            {row('briefcase-outline', t('My jobs'), () => go('/jobs'))}
            {row('person-outline', t('My account'), () => go('/account'))}
            {row('business-outline', t('Business account'), () => go('/business'))}
            {row('mail-outline', t('Contact us'), () => go('/contact'))}
            {docs.filter((d) => d.url).map((d) => (
              <Pressable key={d.id} accessibilityRole="link" onPress={() => void Linking.openURL(d.url!)} style={{ paddingVertical: 12, paddingHorizontal: 14 }}>
                <Text style={{ fontSize: 15, color: UI.ink }}>{d.title}</Text>
              </Pressable>
            ))}
            <View style={{ height: 1, backgroundColor: UI.line, marginVertical: 8 }} />
            {row('log-out-outline', t('Sign out'), () => void unregisterPush().then(() => supabase.auth.signOut()), 'danger')}
          </ScrollView>
        </View>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('Close menu')} />
      </View>
    </Modal>
  );
}
