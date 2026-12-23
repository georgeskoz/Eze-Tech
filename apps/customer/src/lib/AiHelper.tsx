import type { TriageSuggestion } from '@eze/client';
import { ApiError, BRAND, formatPrice, i18n, t } from '@eze/client';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Field } from '@/lib/ui';

interface Props {
  where: { lat: number; lng: number; countryCode?: string } | null;
  /** The customer wants a technician: preselect the suggested service (if any) and keep their description. */
  onBook: (s: TriageSuggestion | null, description: string) => void;
}

/**
 * "Describe your problem": the AI suggests safe things to try first and the right service. The customer can skip it
 * at any time and pick a service themselves.
 */
export function AiHelper({ where, onBook }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TriageSuggestion | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [fixed, setFixed] = useState(false);

  async function ask() {
    if (!where || text.trim().length < 10) return setNote(t('Tell us a little more about the problem (a sentence is enough).'));
    setBusy(true);
    setNote(null);
    try {
      setResult(await api.assist.triage({ description: text.trim(), lat: where.lat, lng: where.lng, countryCode: where.countryCode, language: i18n.get() }));
    } catch (e) {
      // AI off, busy or over the limit: the customer just picks a category on Home.
      setNote(e instanceof ApiError && (e.status === 503 || e.status === 429) ? e.message : t('The helper is not available right now. Pick a category on Home instead.'));
    } finally {
      setBusy(false);
    }
  }

  if (fixed) {
    return (
      <View style={{ backgroundColor: '#EEF5EC', borderRadius: 14, padding: 14, gap: 8 }}>
        <Text style={{ fontWeight: '700' }}>{t("Great, glad it's sorted!")}</Text>
        <Button label={t('I have another problem')} variant="secondary" onPress={() => { setFixed(false); setResult(null); setText(''); }} />
      </View>
    );
  }

  return (
    <View style={{ backgroundColor: BRAND.surface, borderRadius: 16, padding: 14, gap: 10, borderWidth: 1, borderColor: '#E5E5E0' }}>
      <Text style={{ fontSize: 17, fontWeight: '700' }}>{t('Describe your problem')}</Text>
      <Field value={text} onChangeText={setText} placeholder={t('e.g. My laptop is very slow since the last update')} multiline maxLength={2000} style={{ minHeight: 70 }} />
      {!result && <Button label={t('Get quick tips')} onPress={ask} busy={busy} />}
      {note && <Body muted>{note}</Body>}
      {result && (
        <>
          {result.safety_warning && (
            <View style={{ backgroundColor: '#FDECEC', borderRadius: 10, padding: 10 }}>
              <Text style={{ color: BRAND.danger, fontWeight: '700' }}>⚠️ {result.safety_warning}</Text>
            </View>
          )}
          {result.self_help_steps.length > 0 && (
            <>
              <Body>{t('Try these first:')}</Body>
              {result.self_help_steps.map((s, i) => (
                <Text key={i} style={{ fontSize: 15, lineHeight: 21 }}>{i + 1}. {s}</Text>
              ))}
              <Button label={t('That fixed it')} variant="secondary" onPress={() => setFixed(true)} />
            </>
          )}
          {result.service ? (
            <Button
              label={t('Book: {service} · {price}', { service: result.service.name, price: formatPrice(result.service.priceCents, result.service.currency ?? 'cad') })}
              onPress={() => onBook(result, text.trim())}
            />
          ) : (
            <Button label={t('Choose a service myself')} onPress={() => onBook(null, text.trim())} />
          )}
          <Body muted>{t('Suggestions by AI. They can be wrong; a technician will confirm.')}</Body>
        </>
      )}
    </View>
  );
}
