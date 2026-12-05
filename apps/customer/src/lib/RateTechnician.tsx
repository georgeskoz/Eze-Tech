import { BRAND, t } from '@eze/client';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { api } from '@/lib/supabase';
import { Body, Button, Field } from '@/lib/ui';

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
    <View style={{ gap: 10 }}>
      <Body>{t('How did {name} do?', { name: name ?? t('your technician') })}</Body>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setStars(n)} accessibilityRole="button" accessibilityLabel={n > 1 ? t('{n} stars', { n }) : t('1 star')} hitSlop={6}>
            <Text style={{ fontSize: 36, color: n <= stars ? BRAND.yellow : '#D0D0CA' }}>★</Text>
          </Pressable>
        ))}
      </View>
      {stars > 0 && (
        <>
          <Field placeholder={t('Anything to add? (optional)')} value={comment} onChangeText={setComment} multiline maxLength={1000} />
          <Button label={t('Send rating')} busy={busy} onPress={submit} />
        </>
      )}
    </View>
  );
}
