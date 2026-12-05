import { BRAND } from '@eze/client';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

export function Screen({ children }: { children: ReactNode }) {
  return <View style={styles.screen}>{children}</View>;
}
export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}
export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[styles.body, muted && { color: BRAND.muted }]}>{children}</Text>;
}
export function Button({ label, onPress, busy, variant = 'primary' }: { label: string; onPress: () => void; busy?: boolean; variant?: 'primary' | 'secondary' | 'danger' }) {
  const bg = variant === 'primary' ? BRAND.yellow : variant === 'danger' ? BRAND.danger : BRAND.surface;
  const fg = variant === 'danger' ? '#fff' : BRAND.ink;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={busy} style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: pressed || busy ? 0.7 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}
export function Field(props: TextInputProps) {
  return <TextInput placeholderTextColor={BRAND.muted} {...props} style={[styles.input, props.style]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BRAND.background, padding: 20, gap: 14 },
  title: { fontSize: 26, fontWeight: '700', color: BRAND.ink },
  body: { fontSize: 16, color: BRAND.ink, lineHeight: 22 },
  button: { borderRadius: 14, paddingVertical: 16, alignItems: 'center', borderWidth: 1, borderColor: '#E5E5E0' },
  buttonText: { fontSize: 17, fontWeight: '600' },
  input: { backgroundColor: BRAND.surface, borderRadius: 12, padding: 14, fontSize: 16, borderWidth: 1, borderColor: '#E5E5E0' },
});
