import type { TriageSuggestion } from '@eze/client';
import { t } from '@eze/client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { AiHelper } from '@/lib/AiHelper';
import { booking, useBooking } from '@/lib/booking';
import { categoryIcon } from '@/lib/categoryIcons';
import { registerForPush } from '@/lib/push';
import { api } from '@/lib/supabase';
import { Body, Icon, Logo, Page, Subtitle, UI } from '@/lib/ui';
import { useTermsGate } from '@/lib/useTermsGate';
import { useWhereAmI } from '@/lib/useWhereAmI';

/**
 * Home: the city you are in now, "Describe your problem" (AI quick tips), and a tile for each kind of help.
 * Tapping a tile starts the step-by-step request: service → what's going on → suggested fixes → address → review → technician.
 */
export default function Home() {
  useTermsGate();
  const { where, error: whereError, refresh: refreshWhere } = useWhereAmI();
  const { catalog } = useBooking();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    registerForPush().catch(() => {});
  }, []);

  // Prices and services follow the customer: whatever city they are in right now.
  useEffect(() => {
    if (!where) return;
    booking.set({ where });
    setLoading(true);
    api.catalog(where)
      .then((c) => booking.set({ catalog: c }))
      .catch((e) => Alert.alert(t('Could not load services'), e.message))
      .finally(() => setLoading(false));
  }, [where]);

  const cityLabel = where?.city ?? catalog?.market?.name ?? t('Finding your location…');

  // The AI helper suggested a service: start the request with it and go straight to "What's going on?".
  function bookFromAi(s: TriageSuggestion | null, description: string) {
    const cat = s?.service ? catalog?.categories.find((c) => c.services.some((x) => x.id === s.service!.id)) : null;
    const svc = cat?.services.find((x) => x.id === s!.service!.id);
    if (!cat || !svc) {
      booking.set({ notes: description, aiShown: !!s });
      return Alert.alert(t('Choose a service'), t('Pick the kind of help you need below.'));
    }
    booking.start(svc, cat, {
      notes: description,
      aiShown: true,
      aiSummary: s?.summary,
      mode: s?.delivery_mode && svc.deliveryModes.includes(s.delivery_mode) ? s.delivery_mode : svc.deliveryModes.includes('onsite') ? 'onsite' : 'remote',
    });
    // The AI already gave quick tips, so skip the suggested-fixes step.
    router.push({ pathname: '/book/issues', params: { skipFixes: '1' } });
  }

  return (
    <Page tab>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Logo size={120} />
        <Pressable onPress={refreshWhere} accessibilityRole="button" accessibilityLabel={t('Your current city')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '55%' }}>
          <Icon name="location" size={18} color={UI.greenDark} />
          <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: UI.greenDark }}>{cityLabel}</Text>
        </Pressable>
      </View>
      {whereError ? <Body muted>{whereError}</Body> : null}

      {catalog?.market && <AiHelper where={where} onBook={bookFromAi} />}

      {catalog && !catalog.market && (
        <Body muted>{t("Eze Tech isn't available in {city} yet.", { city: where?.city ?? t('this area') })}</Body>
      )}

      {(catalog?.categories.length ?? 0) > 0 && <Subtitle>{t('What do you need help with?')}</Subtitle>}
      {loading && !catalog && <Body muted>{t('Loading…')}</Body>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {(catalog?.categories ?? []).filter((c) => c.services.length > 0).map((c) => (
          <Pressable
            key={c.id}
            accessibilityRole="button"
            onPress={() => {
              booking.set({ category: c });
              router.push({ pathname: '/book/services', params: { categoryId: c.id } });
            }}
            style={({ pressed }) => ({
              width: '47%', flexGrow: 1, backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: UI.line,
              padding: 16, gap: 10, minHeight: 112, opacity: pressed ? 0.8 : 1,
            })}
          >
            <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={categoryIcon(c.slug)} size={24} />
            </View>
            <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{c.name}</Text>
          </Pressable>
        ))}
      </View>
    </Page>
  );
}
