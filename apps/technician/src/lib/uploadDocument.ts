import type { DocumentKind } from '@eze/client';
import * as DocumentPicker from 'expo-document-picker';
import { api, supabase } from '@/lib/supabase';
import { t } from '@eze/client';

const BUCKET = 'technician-documents';

/**
 * Pick a photo or PDF, upload it to the technician's own private folder, and attach it to their profile.
 * Returns false if they cancelled the picker.
 */
export async function pickAndUploadDocument(kind: DocumentKind): Promise<boolean> {
  const picked = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true, multiple: false });
  if (picked.canceled || !picked.assets[0]) return false;
  const file = picked.assets[0];
  if (file.size != null && file.size > 10 * 1024 * 1024) throw new Error(t('Please choose a file under 10 MB.'));

  const { data: user } = await supabase.auth.getUser();
  if (!user.user) throw new Error(t('Please sign in again.'));
  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
  const path = `${user.user.id}/${kind}-${Date.now()}.${ext}`;

  const body = await (await fetch(file.uri)).arrayBuffer();
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: file.mimeType ?? 'application/octet-stream', upsert: false });
  if (error) throw new Error(error.message);
  try {
    await api.technician.addDocument({ kind, storagePath: path, fileName: file.name });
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
