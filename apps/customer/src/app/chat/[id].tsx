import type { ChatMessage } from '@eze/client';
import { locale, t } from '@eze/client';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReportPerson } from '@/lib/ReportPerson';
import { api } from '@/lib/supabase';
import { Avatar, Body, Field, Icon, SectionLabel, TopBar, UI, useKeyboardSpace } from '@/lib/ui';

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
    <View ref={box} onLayout={onLayout} style={{ flex: 1, backgroundColor: UI.surface, paddingTop: insets.top, paddingBottom: Math.max(space, insets.bottom) }}>
      <View style={{ borderBottomWidth: 1, borderBottomColor: UI.line }}>
        <TopBar title={name || t('Chat')} subtitle={t('Your technician')} middle={<Avatar name={name} size={48} soft />} right={<ReportPerson jobId={id} name={name} onBlocked={() => setCanSend(false)} />} />
      </View>
      <FlatList
        ref={list}
        style={{ backgroundColor: UI.background }}
        data={messages}
        keyExtractor={(m) => String(m.id)}
        contentContainerStyle={{ padding: 22, gap: 12 }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        // Keep the newest message in sight when the keyboard opens.
        onLayout={() => list.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<Body muted>{t('No messages yet. Use chat for things like the door code or parking.')}</Body>}
        renderItem={({ item }) => (
          <View style={{ alignSelf: item.mine ? 'flex-end' : 'flex-start', maxWidth: '80%', gap: 4 }}>
            <View
              style={{
                backgroundColor: item.mine ? UI.forest : UI.surface, borderWidth: 1, borderColor: item.mine ? UI.forest : UI.line, borderRadius: 20,
                borderBottomRightRadius: item.mine ? 6 : 20, borderBottomLeftRadius: item.mine ? 20 : 6, paddingVertical: 12, paddingHorizontal: 16,
              }}
            >
              <Text style={{ fontSize: 16, lineHeight: 23, color: item.mine ? '#fff' : UI.ink }}>{item.body}</Text>
            </View>
            <Text style={{ fontSize: 12, color: UI.muted, textAlign: item.mine ? 'right' : 'left' }}>
              {new Date(item.created_at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}
            </Text>
          </View>
        )}
        ListFooterComponent={
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingTop: 6 }}>
            <Icon name="lock-closed-outline" size={14} color={UI.muted} />
            <Text style={{ fontSize: 13, color: UI.muted }}>{t('Keep chats and payments in the app')}</Text>
          </View>
        }
      />
      {canSend ? (
        <View style={{ paddingTop: 12, paddingBottom: 12, gap: 10, borderTopWidth: 1, borderTopColor: UI.line }}>
          <View style={{ paddingHorizontal: 22 }}><SectionLabel>{t('Quick replies')}</SectionLabel></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingHorizontal: 22 }}>
            {/* Fills in the box; nothing is sent until the customer taps send. */}
            {[t("Yes, it's plugged in"), t('Please use the side door'), t('I am running a few minutes late'), t('Please ring the doorbell')].map((q) => (
              <Pressable key={q} accessibilityRole="button" onPress={() => setText(q)} style={{ minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: UI.line, borderRadius: 99, paddingHorizontal: 16 }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: UI.ink }}>{q}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 22, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}>
              <Field style={{ minHeight: 50, maxHeight: 120, borderRadius: 25, backgroundColor: UI.background }} placeholder={t('Message')} value={text} onChangeText={setText} multiline maxLength={2000} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('Send')}
              onPress={send}
              disabled={sending || !text.trim()}
              style={{ width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: UI.forest, opacity: sending || !text.trim() ? 0.5 : 1 }}
            >
              <Icon name="paper-plane-outline" color="#fff" />
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={{ padding: 16 }}>
          <Body muted>{t('Chat is closed for this job.')}</Body>
        </View>
      )}
    </View>
  );
}
