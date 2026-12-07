import type { DocumentKind, IdType } from '@eze/client';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Linking } from 'react-native';
import { api, supabase } from '@/lib/supabase';
import { t } from '@eze/client';

const BUCKET = 'technician-documents';
const MAX_BYTES = 10 * 1024 * 1024;

export type UploadSource = 'camera' | 'file';

interface Picked {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

/** Take a photo with the camera, or choose a photo/PDF already on the phone (or in Drive, iCloud...). Null if cancelled. */
async function pick(source: UploadSource): Promise<Picked | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) void Linking.openSettings();
      throw new Error(t('Please allow the camera to take a photo of your document.'));
    }
    const shot = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, allowsEditing: false, exif: false });
    const a = shot.canceled ? undefined : shot.assets[0];
    if (!a) return null;
    return { uri: a.uri, name: a.fileName ?? `photo-${Date.now()}.jpg`, mimeType: a.mimeType ?? 'image/jpeg', size: a.fileSize };
  }
  const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true, multiple: false });
  const f = picked.canceled ? undefined : picked.assets[0];
  if (!f) return null;
  return { uri: f.uri, name: f.name, mimeType: f.mimeType ?? 'application/octet-stream', size: f.size ?? undefined };
}

/**
 * Get a document from the camera or the phone, upload it to the technician's own private folder, and attach it to
 * their profile. Returns false if they cancelled.
 */
export async function pickAndUploadDocument(
  kind: DocumentKind,
  source: UploadSource = 'file',
  extra: { idType?: IdType; side?: 'front' | 'back' } = {},
): Promise<boolean> {
  const file = await pick(source);
  if (!file) return false;
  if (file.size != null && file.size > MAX_BYTES) throw new Error(t('Please choose a file under 10 MB.'));

  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error(t('Please sign in again.'));
  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
  const path = `${user.user.id}/${kind}${extra.side ? `-${extra.side}` : ''}-${Date.now()}.${ext}`;

  const body = await (await fetch(file.uri)).arrayBuffer();
  if (body.byteLength > MAX_BYTES) throw new Error(t('Please choose a file under 10 MB.'));
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: file.mimeType, upsert: false });
  if (error) throw new Error(error.message);
  try {
    await api.technician.addDocument({ kind, storagePath: path, fileName: file.name, ...extra });
  } catch (e) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw e;
  }
  return true;
}

export async function removeDocument(id: string) {
  const { storagePath } = await api.technician.removeDocument(id);
  await supabase.storage.from(BUCKET).remove([storagePath]);
}

/**
 * Selfie for the profile photo: opens the front camera, uploads to the public 'avatars' bucket (own folder only),
 * and saves it on the profile. Customers see it; the review team compares it with the ID. Returns false if cancelled.
 */
export async function takeSelfie(): Promise<boolean> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    if (!perm.canAskAgain) void Linking.openSettings();
    throw new Error(t('Please allow the camera to take your selfie.'));
  }
  const shot = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1], exif: false,
    cameraType: ImagePicker.CameraType.front,
  });
  const a = shot.canceled ? undefined : shot.assets[0];
  if (!a) return false;
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error(t('Please sign in again.'));
  const path = `${user.user.id}/selfie-${Date.now()}.jpg`;
  const body = await (await fetch(a.uri)).arrayBuffer();
  if (body.byteLength > 5 * 1024 * 1024) throw new Error(t('That photo is too large. Please try again.'));
  const { error } = await supabase.storage.from('avatars').upload(path, body, { contentType: a.mimeType ?? 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message);
  await api.technician.setAvatar(path);
  return true;
}
