import type { ChatMessage } from '@eze/client';
import { BRAND, locale, t } from '@eze/client';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '@/lib/supabase';
import { Body, Field, useKeyboardSpace } from '@/lib/ui';

/** Chat with the other person on a job. New messages arrive every few seconds while the screen is open, and by push otherwise. */
export default function ChatScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [canSend, setCanSend] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<FlatList<ChatMessage>>(null);
  const lastId = useRef(0);
  const { box, space, onLayout } = useKeyboardSpace();
  const insets = useSafeAreaInsets();

  const load = useCallback(async () => {
    const thread = await api.jobs.messages(id, lastId.current || undefined);
    setCanSend(thread.canSend);
    if (thread.messages.length) {
      lastId.current = thread.messages[thread.messages.length - 1]!.id;
      setMessages((prev) => [...prev, ...thread.messages.filter((m) => !prev.some((p) => p.id === m.id))]);
    }
  }, [id]);

  useEffect(() => {
    load().catch((e) => Alert.alert(t('Chat'), e.message));
    const timer = setInterval(() => void load().catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [load]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const m = await api.jobs.sendMessage(id, body);
      setText('');
      lastId.current = Math.max(lastId.current, m.id);
      setMessages((prev) => [...prev, m]);
    } catch (e) {
      Alert.alert(t("Couldn't send"), (e as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <View ref={box} onLayout={onLayout} style={{ flex: 1, backgroundColor: BRAND.background, paddingBottom: Math.max(space, insets.bottom) }}>
      <Stack.Screen options={{ title: name ? t('Chat with {name}', { name }) : t('Chat') }} />
      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => String(m.id)}
        contentContainerStyle={{ padding: 16, gap: 8 }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        // Keep the newest message in sight when the keyboard opens.
        onLayout={() => list.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<Body muted>{t('No messages yet. Use chat for things like the door code or parking.')}</Body>}
        renderItem={({ item }) => (
          <View
            style={{
              alignSelf: item.mine ? 'flex-end' : 'flex-start',
              maxWidth: '80%',
              backgroundColor: item.mine ? BRAND.yellow : BRAND.surface,
              borderRadius: 14,
              paddingVertical: 8,
              paddingHorizontal: 12,
            }}
          >
            <Text style={{ fontSize: 16, color: BRAND.ink }}>{item.body}</Text>
            <Text style={{ fontSize: 11, color: BRAND.muted, marginTop: 2 }}>
              {new Date(item.created_at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}
            </Text>
          </View>
        )}
      />
      {canSend ? (
        <View style={{ flexDirection: 'row', gap: 8, padding: 12, alignItems: 'flex-end' }}>
          <Field style={{ flex: 1, maxHeight: 120 }} placeholder={t('Message')} value={text} onChangeText={setText} multiline maxLength={2000} />
          <Pressable
            accessibilityRole="button"
            onPress={send}
            disabled={sending || !text.trim()}
            style={{ backgroundColor: BRAND.yellow, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, opacity: sending || !text.trim() ? 0.5 : 1 }}
          >
            <Text style={{ fontWeight: '600', color: BRAND.ink }}>{t('Send')}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ padding: 16 }}>
          <Body muted>{t('Chat is closed for this job.')}</Body>
        </View>
      )}
    </View>
  );
}
