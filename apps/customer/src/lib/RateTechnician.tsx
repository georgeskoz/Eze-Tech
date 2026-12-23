import { t } from '@eze/client';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Button, Card, Field, Icon, UI } from '@/lib/ui';

/** One rating per job, 1 to 5 stars with an optional comment. */
export function RateTechnician({ jobId, name, onDone }: { jobId: string; name: string | null; onDone: () => void }) {
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await api.jobs.review(jobId, stars, comment.trim() || undefined);
      onDone();
    } catch (e) {
      Alert.alert(t('Could not save your rating'), (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ alignItems: 'stretch' }}>
      <Text style={{ fontSize: 18, fontWeight: '800', textAlign: 'center', color: UI.ink }}>{t('How did {name} do?', { name: name ?? t('your technician') })}</Text>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setStars(n)} accessibilityRole="button" accessibilityLabel={n > 1 ? t('{n} stars', { n }) : t('1 star')} hitSlop={6}>
            <Icon name={n <= stars ? 'star' : 'star-outline'} size={38} color={n <= stars ? '#E0A800' : '#B4C2B8'} />
          </Pressable>
        ))}
      </View>
      {stars > 0 && (
        <>
          <Field placeholder={t('Anything to add? (optional)')} value={comment} onChangeText={setComment} multiline maxLength={1000} />
          <Button label={t('Send rating')} busy={busy} onPress={submit} />
        </>
      )}
    </Card>
  );
}
