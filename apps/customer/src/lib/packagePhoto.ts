import { t } from '@eze/client';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { supabase } from '@/lib/supabase';

const BUCKET = 'package-photos';
const MAX_BYTES = 10 * 1024 * 1024;

/** Take or choose a photo of the package and upload it to the customer's own private folder. Null if cancelled. */
export async function addPackagePhoto(source: 'camera' | 'gallery'): Promise<{ path: string; uri: string } | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) void Linking.openSettings();
      throw new Error(t('Please allow the camera to take a photo of the package.'));
    }
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6, allowsEditing: false, exif: false };
  const r = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return null;
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error(t('Please sign in again.'));
  const body = await (await fetch(a.uri)).arrayBuffer();
  if (body.byteLength > MAX_BYTES) throw new Error(t('That photo is too large. Please try again.'));
  const type = a.mimeType && ['image/png', 'image/webp', 'image/heic'].includes(a.mimeType) ? a.mimeType : 'image/jpeg';
  const path = `${data.user.id}/package-${Date.now()}.${type.split('/')[1]!.replace('jpeg', 'jpg')}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: type, upsert: false });
  if (error) throw new Error(t('Upload failed: {reason}', { reason: error.message }));
  return { path, uri: a.uri };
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
