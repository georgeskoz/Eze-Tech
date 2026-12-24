import { t } from '@eze/client';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { supabase } from '@/lib/supabase';

const BUCKET = 'package-photos';
const MAX_BYTES = 10 * 1024 * 1024;

export interface ProofPhoto {
  path: string;
  uri: string;
}

/** Proof photos are taken now, with the camera (no gallery), and go to the courier's own private folder. Null if cancelled. */
export async function takePackagePhoto(): Promise<ProofPhoto | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    if (!perm.canAskAgain) void Linking.openSettings();
    throw new Error(t('Please allow the camera to take a photo of the package.'));
  }
  const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.5, allowsEditing: false, exif: false });
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error(t('Please sign in again.'));
  const body = await (await fetch(a.uri)).arrayBuffer();
  if (body.byteLength > MAX_BYTES) throw new Error(t('That photo is too large. Please try again.'));
  const type = a.mimeType && ['image/png', 'image/webp', 'image/heic'].includes(a.mimeType) ? a.mimeType : 'image/jpeg';
  const path = `${data.user.id}/proof-${Date.now()}.${type.split('/')[1]!.replace('jpeg', 'jpg')}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: type, upsert: false });
  if (error) throw new Error(t('Upload failed: {reason}', { reason: error.message }));
  return { path, uri: a.uri };
}

/** Where the phone is when the courier finishes, kept with the proof. Never blocks the delivery. */
export async function whereNow(): Promise<{ lat?: number; lng?: number }> {
  const p = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }).catch(() => null);
  return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : {};
}

/** Short-lived links to the photos of a package (the storage folder is private). */
export function usePhotoLinks(paths: string[]): Record<string, string> {
  const [links, setLinks] = useState<Record<string, string>>({});
  const key = paths.join('|');
  useEffect(() => {
    if (!key) return;
    let on = true;
    void supabase.storage.from(BUCKET).createSignedUrls(key.split('|'), 60 * 60).then(({ data }) => {
      if (on) setLinks(Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl as string])));
    });
    return () => {
      on = false;
    };
  }, [key]);
  return links;
}
