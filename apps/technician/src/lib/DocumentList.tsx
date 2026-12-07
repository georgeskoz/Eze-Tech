import type { DocumentKind, IdType, TechnicianProfile } from '@eze/client';
import { DOCUMENT_KINDS, ID_TYPES, t } from '@eze/client';
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { pickAndUploadDocument, removeDocument, type UploadSource } from '@/lib/uploadDocument';
import { Badge, Chip, Icon, type IconName, UI } from '@/lib/ui';

const ICONS: Record<DocumentKind, IconName> = {
  government_id: 'id-card-outline',
  police_check: 'shield-checkmark-outline',
  certification: 'school-outline',
  resume: 'reader-outline',
  drivers_licence: 'car-outline',
  insurance: 'umbrella-outline',
  other: 'attach-outline',
};
// Required first, then the ones that help customers pick you.
const ORDER: DocumentKind[] = ['government_id', 'police_check', 'resume', 'certification', 'drivers_licence', 'insurance', 'other'];

export const isRequired = (kind: DocumentKind) => (DOCUMENT_KINDS.find((k) => k.kind === kind)?.label ?? '').includes('(required)');
export const docLabel = (kind: DocumentKind) => t(DOCUMENT_KINDS.find((k) => k.kind === kind)?.label ?? kind).replace(t(' (required)'), '');

/** One card per document type. Each offers "Take photo" (camera) or "Choose file" (photo or PDF already on the phone). */
export function DocumentList({ profile, onChange }: { profile: TechnicianProfile; onChange: () => Promise<unknown> }) {
  const [busy, setBusy] = useState<string | null>(null);
  // Which ID the technician is adding: passport, PR card, green card... (old app had one generic upload).
  const country = profile.home_country_code ?? null;
  const idChoices = ID_TYPES.filter((i) => !country || i.country === country || i.country === 'any');
  const lastId = profile.documents.find((d) => d.kind === 'government_id' && d.id_type)?.id_type ?? null;
  const [idType, setIdType] = useState<IdType | null>(lastId);
  const idInfo = ID_TYPES.find((i) => i.value === idType);
  // For two-sided cards the first photo is the front, the next the back.
  const idSide = (): 'front' | 'back' | undefined => {
    if (!idInfo?.twoSides) return undefined;
    const sides = profile.documents.filter((d) => d.kind === 'government_id' && d.id_type === idType && d.status !== 'rejected').map((d) => d.side);
    return sides.includes('front') && !sides.includes('back') ? 'back' : 'front';
  };

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
      await onChange();
    } catch (e) {
      Alert.alert(t('Something went wrong'), (e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      {ORDER.map((kind) => {
        const files = profile.documents.filter((d) => d.kind === kind);
        const required = isRequired(kind);
        const ok = files.some((d) => d.status !== 'rejected');
        return (
          <View key={kind} style={{ backgroundColor: UI.surface, borderRadius: UI.radius, borderWidth: 1, borderColor: ok ? UI.green : UI.line, padding: 14, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: ok ? UI.greenSoft : UI.yellowSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={ok ? 'checkmark-circle' : ICONS[kind]} size={24} color={ok ? UI.greenDark : UI.ink} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 16, fontWeight: '700', color: UI.ink }}>{docLabel(kind)}</Text>
                <Badge label={required ? t('Required') : t('Optional')} tone={required ? 'yellow' : 'muted'} />
              </View>
            </View>

            {files.map((d) => (
              <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: UI.background, borderRadius: 10, padding: 10 }}>
                <Icon name="document-attach-outline" size={18} color={UI.muted} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: UI.ink }}>
                    {d.id_type ? `${t(ID_TYPES.find((i) => i.value === d.id_type)?.label ?? d.id_type)}${d.side ? ` · ${d.side === 'front' ? t('Front') : t('Back')}` : ''}` : (d.file_name ?? docLabel(kind))}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: d.status === 'accepted' ? UI.greenDark : d.status === 'rejected' ? UI.danger : UI.muted }}>
                    {d.status === 'accepted' ? t('Accepted') : d.status === 'rejected' ? t('Rejected') : t('Waiting for review')}
                  </Text>
                  {d.status === 'rejected' && d.reviewer_note ? <Text style={{ fontSize: 12, color: UI.danger }}>{d.reviewer_note}</Text> : null}
                </View>
                {d.status !== 'accepted' &&
                  (busy === d.id ? (
                    <ActivityIndicator color={UI.muted} />
                  ) : (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('Remove')} onPress={() => void run(d.id, () => removeDocument(d.id))} hitSlop={10}>
                      <Icon name="trash-outline" size={20} color={UI.danger} />
                    </Pressable>
                  ))}
              </View>
            ))}

            {kind === 'government_id' && (
              <View style={{ gap: 8 }}>
                <Text style={{ fontWeight: '700', color: UI.ink }}>{t('Which ID are you adding?')}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {idChoices.map((i) => <Chip key={i.value} label={t(i.label)} selected={idType === i.value} onPress={() => setIdType(i.value)} />)}
                </View>
                {idInfo?.twoSides && (
                  <Text style={{ color: UI.muted }}>
                    {idSide() === 'back' ? t('Now add the back of the card.') : t('Add the front of the card, then the back.')}
                  </Text>
                )}
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 10, opacity: kind === 'government_id' && !idType ? 0.4 : 1 }}>
              {(['camera', 'file'] as UploadSource[]).map((source) => {
                const key = `${kind}-${source}`;
                return (
                  <Pressable
                    key={source}
                    accessibilityRole="button"
                    disabled={!!busy || (kind === 'government_id' && !idType)}
                    onPress={() =>
                      void run(key, () =>
                        pickAndUploadDocument(kind, source, kind === 'government_id' && idType ? { idType, side: idSide() } : {}),
                      )
                    }
                    style={({ pressed }) => ({
                      flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderRadius: 12,
                      backgroundColor: source === 'camera' ? UI.yellow : UI.background, borderWidth: 1, borderColor: source === 'camera' ? UI.yellow : UI.line,
                      opacity: pressed || (busy && busy !== key) ? 0.6 : 1,
                    })}
                  >
                    {busy === key ? <ActivityIndicator color={UI.ink} /> : <Icon name={source === 'camera' ? 'camera-outline' : 'folder-open-outline'} size={19} />}
                    <Text style={{ fontWeight: '700', color: UI.ink }}>{source === 'camera' ? t('Take photo') : t('Choose file')}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}
