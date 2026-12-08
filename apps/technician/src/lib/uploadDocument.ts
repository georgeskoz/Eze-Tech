import type { DocumentKind, IdType, TechnicianProfile } from '@eze/client';
import { t } from '@eze/client';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Linking, Platform } from 'react-native';
import { api, supabase } from '@/lib/supabase';

const BUCKET = 'technician-documents';
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SELFIE_BYTES = 5 * 1024 * 1024;
/** What the camera or gallery was opened for, so a photo taken just before Android closed the app is not lost. */
const PENDING_KEY = 'eze.pendingPick';

/** camera = take a photo now, gallery = a photo already on the phone, file = a PDF or file (Downloads, Drive...). */
export type UploadSource = 'camera' | 'gallery' | 'file';

type Extra = { idType?: IdType; side?: 'front' | 'back' };
type Pending = { purpose: 'selfie' } | { purpose: 'document'; kind: DocumentKind; extra: Extra };

interface Picked {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
}

const fromAsset = (a: ImagePicker.ImagePickerAsset): Picked => ({
  uri: a.uri,
  name: a.fileName ?? `photo-${Date.now()}.jpg`,
  mimeType: a.mimeType ?? 'image/jpeg',
  size: a.fileSize,
});

async function launchImage(source: 'camera' | 'gallery', pending: Pending, options: ImagePicker.ImagePickerOptions) {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      if (!perm.canAskAgain) void Linking.openSettings();
      throw new Error(pending.purpose === 'selfie' ? t('Please allow the camera to take your selfie.') : t('Please allow the camera to take a photo of your document.'));
    }
  }
  // Android sometimes closes the app while the camera is open; remember why it was opened so we can finish on return.
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => {});
  try {
    const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    return result.canceled ? null : (result.assets[0] ?? null);
  } finally {
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
  }
}

/** Take a photo with the camera, pick one from the gallery, or choose a PDF/file (Downloads, Drive, iCloud...). Null if cancelled. */
async function pick(source: UploadSource, pending: Pending): Promise<Picked | null> {
  if (source === 'file') {
    const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true, multiple: false });
    const f = picked.canceled ? undefined : picked.assets[0];
    if (!f) return null;
    return { uri: f.uri, name: f.name, mimeType: f.mimeType ?? 'application/octet-stream', size: f.size ?? undefined };
  }
  const a = await launchImage(source, pending, { mediaTypes: ['images'], quality: 0.7, allowsEditing: false, exif: false });
  return a ? fromAsset(a) : null;
}

async function myId() {
  const { data } = await supabase.auth.getUser();
  if (!data.user) throw new Error(t('Please sign in again.'));
  return data.user.id;
}

async function uploadDocumentFile(file: Picked, kind: DocumentKind, extra: Extra) {
  if (file.size != null && file.size > MAX_BYTES) throw new Error(t('Please choose a file under 10 MB.'));
  const uid = await myId();
  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
  const path = `${uid}/${kind}${extra.side ? `-${extra.side}` : ''}-${Date.now()}.${ext}`;

  const body = await (await fetch(file.uri)).arrayBuffer();
  if (body.byteLength > MAX_BYTES) throw new Error(t('Please choose a file under 10 MB.'));
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: file.mimeType, upsert: false });
  if (error) throw new Error(t('Upload failed: {reason}', { reason: error.message }));
  try {
    await api.technician.addDocument({ kind, storagePath: path, fileName: file.name, ...extra });
  } catch (e) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw e;
  }
}

/**
 * Get a document from the camera, the gallery or the phone's files, upload it to the technician's own private
 * folder, and attach it to their profile. Returns false if they cancelled.
 */
export async function pickAndUploadDocument(kind: DocumentKind, source: UploadSource = 'file', extra: Extra = {}): Promise<boolean> {
  const file = await pick(source, { purpose: 'document', kind, extra });
  if (!file) return false;
  await uploadDocumentFile(file, kind, extra);
  return true;
}

export async function removeDocument(id: string) {
  const { storagePath } = await api.technician.removeDocument(id);
  await supabase.storage.from(BUCKET).remove([storagePath]);
}

/** Short-lived links to see the technician's own uploaded files (the bucket is private). */
export async function documentLinks(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl as string]));
}

async function uploadSelfie(a: Picked): Promise<TechnicianProfile> {
  const uid = await myId();
  const body = await (await fetch(a.uri)).arrayBuffer();
  if (body.byteLength > MAX_SELFIE_BYTES) throw new Error(t('That photo is too large. Please try again.'));
  const ext = a.mimeType === 'image/png' ? 'png' : a.mimeType === 'image/webp' ? 'webp' : a.mimeType === 'image/heic' ? 'heic' : 'jpg';
  const path = `${uid}/selfie-${Date.now()}.${ext}`;
  const contentType = ext === 'jpg' ? 'image/jpeg' : a.mimeType;
  const { error } = await supabase.storage.from('avatars').upload(path, body, { contentType, upsert: false });
  if (error) throw new Error(t('Upload failed: {reason}', { reason: error.message }));
  return api.technician.setAvatar(path);
}

/**
 * Profile photo: a selfie with the front camera, or a photo from the gallery. Uploaded to the public 'avatars'
 * bucket (own folder only) and saved on the profile. Customers see it; the review team compares it with the ID.
 * `onPicked` gets the photo on the phone right away so it shows while it uploads. Returns the saved profile,
 * or null if cancelled.
 */
export async function takeSelfie(source: 'camera' | 'gallery' = 'camera', onPicked?: (uri: string) => void): Promise<TechnicianProfile | null> {
  // No crop screen: on some Android phones the crop step dropped the photo. The photo is shown in a circle anyway.
  const a = await launchImage(source, { purpose: 'selfie' }, {
    mediaTypes: ['images'], quality: 0.5, allowsEditing: false, exif: false,
    ...(source === 'camera' ? { cameraType: ImagePicker.CameraType.front } : {}),
  });
  if (!a) return null;
  onPicked?.(a.uri);
  return uploadSelfie(fromAsset(a));
}

/**
 * Android can close the app while the camera or gallery is open (low memory). When the app opens again, finish the
 * upload of the photo that was taken. Returns what was saved, or null if nothing was waiting.
 */
export async function finishPendingUpload(): Promise<'selfie' | 'document' | null> {
  if (Platform.OS !== 'android') return null;
  const raw = await AsyncStorage.getItem(PENDING_KEY).catch(() => null);
  if (!raw) return null;
  await AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
  const result = await ImagePicker.getPendingResultAsync();
  if (!result || !('assets' in result) || result.canceled || !result.assets?.[0]) return null;
  const pending = JSON.parse(raw) as Pending;
  const file = fromAsset(result.assets[0]);
  if (pending.purpose === 'selfie') {
    await uploadSelfie(file);
    return 'selfie';
  }
  await uploadDocumentFile(file, pending.kind, pending.extra);
  return 'document';
}
