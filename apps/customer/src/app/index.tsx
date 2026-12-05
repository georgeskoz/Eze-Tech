import * as Location from 'expo-location';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, View } from 'react-native';
import { api, supabase } from '@/lib/supabase';
import { Body, Button, Field, Screen, Title } from '@/lib/ui';

/**
 * Phase 1 home: describe the problem and request help.
 * TODO(phase 2): category picker, AI self-help step before submitting, saved addresses, photos.
 */
export default function Home() {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [autoMatch, setAutoMatch] = useState(false);
  const [busy, setBusy] = useState(false);

  async function request() {
    setBusy(true);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) throw new Error('We need your location to find technicians near you.');
      const pos = await Location.getCurrentPositionAsync({});
      const job = await api.jobs.create({
        title,
        description: details || undefined,
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        matchMode: autoMatch ? 'auto' : 'customer_pick',
      });
      await api.jobs.submit(job.id);
      router.push({ pathname: '/job/[id]', params: { id: job.id } });
    } catch (e) {
      Alert.alert('Could not send request', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Eze Tech'}} />
      <Title>What do you need help with?</Title>
      <Field value={title} onChangeText={setTitle} placeholder="e.g. My Wi-Fi keeps dropping" />
      <Field value={details} onChangeText={setDetails} placeholder="Anything else the technician should know" multiline style={{ minHeight: 90 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Body>Match me with the best technician automatically</Body>
        <Switch value={autoMatch} onValueChange={setAutoMatch} />
      </View>
      <Button label={autoMatch ? 'Find me a technician' : 'See nearby technicians'} onPress={request} busy={busy} />
      <Button label="Sign out" variant="secondary" onPress={() => supabase.auth.signOut()} />
    </Screen>
  );
}
