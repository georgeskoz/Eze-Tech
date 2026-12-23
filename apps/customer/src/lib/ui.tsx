import Ionicons from '@expo/vector-icons/Ionicons';
import { BRAND, t } from '@eze/client';
import { type ComponentProps, createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  type HostInstance,
  type KeyboardEvent,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

/** Design tokens shared by every screen (old Eze Tech yellow + green, modern spacing). */
export const UI = {
  ...BRAND,
  yellowSoft: '#FDF7D6',
  greenSoft: '#EAF4E8',
  greenDark: '#3B7A36',
  line: '#E7E5DF',
  /** From Georges' 2026 screens: dark green header, round buttons and grey-green text on it, pale green icon tiles. */
  forest: '#1E5A3A',
  forestLight: '#3C7055',
  onForest: '#C5D6CC',
  mint: '#E7F4EA',
  radius: 16,
};

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 22, color = UI.ink }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

/** Simple padded screen (used by older screens). */
export function Screen({ children }: { children: ReactNode }) {
  return <View style={styles.screen}>{children}</View>;
}

/** Lets a text box ask the page around it to scroll it into view above the keyboard. */
const RevealContext = createContext<((node: HostInstance | null) => void) | null>(null);

/**
 * Keeps its content above the on-screen keyboard. Works the same on iPhone and Android (Android 15+ no longer
 * shrinks the app for the keyboard, so the old Android setting left text boxes hidden under it).
 */
export function useKeyboardSpace() {
  const box = useRef<HostInstance>(null);
  const [space, setSpace] = useState(0);
  const measure = useCallback(() => {
    const kb = Keyboard.isVisible() ? Keyboard.metrics() : undefined;
    if (!kb || !box.current) return setSpace(0);
    box.current.measureInWindow((_x, y, _w, h) => setSpace(Math.max(0, Math.round(y + h - kb.screenY))));
  }, []);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (e: KeyboardEvent) => {
      box.current?.measureInWindow((_x, y, _w, h) => setSpace(Math.max(0, Math.round(y + h - e.endCoordinates.screenY))));
    });
    const hide = Keyboard.addListener(hideEvent, () => setSpace(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // Older Android phones still shrink the app themselves: re-measure when our size changes so space is not added twice.
  return { box, space, onLayout: measure };
}

/** Full-height scrolling page with safe areas, keyboard handling and an optional sticky footer for the main buttons. */
export function Page({ children, footer, header = false, tab = false }: { children: ReactNode; footer?: ReactNode; header?: boolean; tab?: boolean }) {
  // A screen inside the bottom tabs: the tab bar already covers the bottom edge.
  const edges = tab ? (header ? [] : ['top']) : header ? ['bottom'] : ['top', 'bottom'];
  const { box, space, onLayout } = useKeyboardSpace();
  const scroll = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  const footerHeight = useRef(0);
  const focused = useRef<HostInstance | null>(null);

  // Scroll the text box being typed in (with its label and hint) so it sits just above the keyboard and buttons.
  const revealNow = useCallback(() => {
    const node = focused.current;
    const kb = Keyboard.isVisible() ? Keyboard.metrics() : undefined;
    if (!node || !kb) return;
    node.measureInWindow((_x, top, _w, h) => {
      const visibleBottom = kb.screenY - footerHeight.current - 12;
      const over = top + h - visibleBottom;
      if (over > 0) scroll.current?.scrollTo({ y: scrollY.current + Math.min(over, Math.max(0, top - 60)), animated: true });
      else if (top < 60) scroll.current?.scrollTo({ y: Math.max(0, scrollY.current + top - 80), animated: true });
    });
  }, []);
  const reveal = useCallback(
    (node: HostInstance | null) => {
      focused.current = node;
      // If the keyboard is already open, scroll now; otherwise the keyboard effect below does it once it opens.
      if (Keyboard.isVisible()) setTimeout(revealNow, 80);
    },
    [revealNow],
  );
  useEffect(() => {
    if (space > 0) {
      const id = setTimeout(revealNow, 120);
      return () => clearTimeout(id);
    }
  }, [space, revealNow]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: UI.background }} edges={edges as ('top' | 'bottom')[]}>
      <View
        ref={box}
        onLayout={() => {
          onLayout();
          setTimeout(revealNow, 120);
        }}
        style={{ flex: 1, paddingBottom: space }}
      >
        <RevealContext.Provider value={reveal}>
          <ScrollView
            ref={scroll}
            contentContainerStyle={styles.page}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            scrollEventThrottle={32}
            onScroll={(e) => (scrollY.current = e.nativeEvent.contentOffset.y)}
          >
            {children}
          </ScrollView>
        </RevealContext.Provider>
        {footer ? (
          <View style={styles.footer} onLayout={(e) => (footerHeight.current = e.nativeEvent.layout.height)}>
            {footer}
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

export function Logo({ size = 180 }: { size?: number }) {
  return <Image source={require('../../assets/logo.png')} style={{ width: size, height: size * 0.5, resizeMode: 'contain' }} accessibilityLabel="Eze Tech" />;
}

/** Big round icon with a title and a line of explanation, at the top of a step. */
export function Hero({ icon, title, subtitle, tone = 'yellow' }: { icon: IconName; title: string; subtitle?: string; tone?: 'yellow' | 'green' }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
      <View style={[styles.heroIcon, { backgroundColor: tone === 'green' ? UI.greenSoft : UI.yellowSoft }]}>
        <Icon name={icon} size={34} color={tone === 'green' ? UI.greenDark : UI.ink} />
      </View>
      <Text style={[styles.title, { textAlign: 'center' }]}>{title}</Text>
      {subtitle ? <Text style={[styles.body, { color: UI.muted, textAlign: 'center' }]}>{subtitle}</Text> : null}
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}
export function Subtitle({ children }: { children: ReactNode }) {
  return <Text style={styles.subtitle}>{children}</Text>;
}
export function Body({ children, muted, center }: { children: ReactNode; muted?: boolean; center?: boolean }) {
  return <Text style={[styles.body, muted && { color: UI.muted }, center && { textAlign: 'center' }]}>{children}</Text>;
}

type Variant = 'primary' | 'green' | 'secondary' | 'ghost' | 'danger';
export function Button({
  label,
  onPress,
  busy,
  disabled,
  icon,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  variant?: Variant;
}) {
  const bg = { primary: UI.yellow, green: UI.green, secondary: UI.surface, ghost: 'transparent', danger: UI.surface }[variant];
  const fg = { primary: UI.ink, green: '#fff', secondary: UI.ink, ghost: UI.greenDark, danger: UI.danger }[variant];
  const border = variant === 'secondary' || variant === 'danger' ? UI.line : 'transparent';
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.45 : pressed || busy ? 0.75 : 1 }]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={20} color={fg} /> : null}
          <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label?: string; hint?: string }) {
  const reveal = useContext(RevealContext);
  const wrap = useRef<HostInstance>(null);
  return (
    <View ref={wrap} style={{ gap: 6 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={UI.muted}
        {...props}
        onFocus={(e) => {
          props.onFocus?.(e);
          reveal?.(wrap.current);
        }}
        style={[styles.input, props.multiline && { minHeight: 110, textAlignVertical: 'top' }, props.style]}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Card({ children, tone, style }: { children: ReactNode; tone?: 'yellow' | 'green'; style?: ViewStyle }) {
  const bg = tone === 'yellow' ? UI.yellowSoft : tone === 'green' ? UI.greenSoft : UI.surface;
  return <View style={[styles.card, { backgroundColor: bg, borderColor: tone ? 'transparent' : UI.line }, style]}>{children}</View>;
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress: () => void; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: UI.green, borderColor: UI.green }]}
    >
      {icon ? <Icon name={icon} size={16} color={selected ? '#fff' : UI.ink} /> : null}
      <Text style={{ color: selected ? '#fff' : UI.ink, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Small capitals above a group ("CATEGORIES"). */
export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={{ fontSize: 13, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', color: UI.muted, marginTop: 4 }}>{children}</Text>;
}

/** Progress bar for a wizard: "Step 2 of 5", with an optional tag on the right saying what to do in this step. */
export function Steps({ current, total, label, tag }: { current: number; total: number; label?: string; tag?: string }) {
  return (
    <View style={{ gap: tag ? 12 : 6 }}>
      {tag ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: UI.forest }}>{label}</Text>
          <View style={{ borderWidth: 1, borderColor: UI.line, borderRadius: 11, paddingVertical: 5, paddingHorizontal: 10 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: UI.ink }}>{tag}</Text>
          </View>
        </View>
      ) : label ? <Text style={styles.hint}>{label}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= current ? UI.green : UI.line }} />
        ))}
      </View>
    </View>
  );
}

export function Badge({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'green' | 'yellow' | 'danger' }) {
  const bg = { muted: '#F0EFEB', green: UI.greenSoft, yellow: UI.yellowSoft, danger: '#FDECE4' }[tone];
  const fg = { muted: UI.muted, green: UI.greenDark, yellow: '#7A6300', danger: UI.danger }[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 99, paddingVertical: 3, paddingHorizontal: 10, alignSelf: 'flex-start' }}>
      <Text style={{ color: fg, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

/** A tappable row with an icon, a title, an optional line under it, and a chevron. */
export function ListRow({ icon, title, subtitle, onPress, right, danger }: { icon: IconName; title: string; subtitle?: string; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: '#FAFAF7' }]}>
      <View style={[styles.rowIcon, danger && { backgroundColor: '#FDECE4' }]}>
        <Icon name={icon} size={20} color={danger ? UI.danger : UI.greenDark} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: danger ? UI.danger : UI.ink }}>{title}</Text>
        {subtitle ? <Text style={styles.hint}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron-forward" size={18} color={UI.muted} /> : null)}
    </Pressable>
  );
}

/** A choice in a list: round radio for one answer, square checkbox for several (like the 2019 app's lists). */
export function Choice({ label, detail, right, selected, onPress, multi }: { label: string; detail?: string; right?: string; selected: boolean; onPress: () => void; multi?: boolean }) {
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, selected && { borderColor: UI.green, backgroundColor: UI.greenSoft }, pressed && { opacity: 0.85 }]}
    >
      <Icon name={multi ? (selected ? 'checkbox' : 'square-outline') : selected ? 'radio-button-on' : 'radio-button-off'} size={24} color={selected ? UI.greenDark : UI.muted} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, fontWeight: '600', color: UI.ink }}>{label}</Text>
        {detail ? <Text style={styles.hint}>{detail}</Text> : null}
      </View>
      {right ? <Text style={{ fontSize: 16, fontWeight: '800', color: UI.ink }}>{right}</Text> : null}
    </Pressable>
  );
}

/** "Label ........ amount" line on a receipt or review screen. */
export function MoneyRow({ label, amount, bold }: { label: string; amount: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ flex: 1, fontSize: bold ? 18 : 16, fontWeight: bold ? '800' : '400', color: bold ? UI.ink : UI.muted }}>{label}</Text>
      <Text style={{ fontSize: bold ? 18 : 16, fontWeight: bold ? '800' : '600', color: UI.ink }}>{amount}</Text>
    </View>
  );
}

/** Stars for a rating, e.g. ★★★★☆ 4.3 (12). */
export function Stars({ avg, count }: { avg: number | null; count?: number }) {
  if (avg == null || count === 0) return <Badge label={t('New on Eze Tech')} tone="yellow" />;
  const full = Math.round(avg);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {Array.from({ length: 5 }, (_, i) => <Icon key={i} name={i < full ? 'star' : 'star-outline'} size={15} color="#E0A800" />)}
      <Text style={{ fontSize: 14, fontWeight: '700', color: UI.ink }}>{avg.toFixed(1)}</Text>
      {count != null ? <Text style={styles.hint}>({count})</Text> : null}
    </View>
  );
}

export function Avatar({ name, size = 64, uri }: { name?: string | null; size?: number; uri?: string | null }) {
  if (uri) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: UI.yellowSoft }} accessibilityLabel={name ?? undefined} />;
  }
  const initials = (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: UI.yellow, alignItems: 'center', justifyContent: 'center' }}>
      {initials ? <Text style={{ fontSize: size * 0.38, fontWeight: '800', color: UI.ink }}>{initials}</Text> : <Icon name="person" size={size * 0.5} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UI.background, padding: 20, gap: 14 },
  page: { padding: 22, gap: 16, paddingBottom: 40, flexGrow: 1 },
  footer: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 14, gap: 10, backgroundColor: UI.background, borderTopWidth: 1, borderTopColor: UI.line },
  heroIcon: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '800', color: UI.ink },
  subtitle: { fontSize: 18, fontWeight: '700', color: UI.ink, marginTop: 4 },
  body: { fontSize: 16, color: UI.ink, lineHeight: 23 },
  label: { fontSize: 14, fontWeight: '700', color: UI.ink },
  hint: { fontSize: 13, color: UI.muted, lineHeight: 18 },
  button: { borderRadius: UI.radius, paddingVertical: 16, paddingHorizontal: 18, alignItems: 'center', borderWidth: 1, minHeight: 54, justifyContent: 'center' },
  buttonText: { fontSize: 17, fontWeight: '700' },
  input: { backgroundColor: UI.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 14, fontSize: 17, borderWidth: 1, borderColor: UI.line, color: UI.ink },
  card: { borderRadius: UI.radius, padding: 16, gap: 10, borderWidth: 1 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: UI.line, backgroundColor: UI.surface },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1.5, borderColor: UI.line, backgroundColor: UI.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 14, backgroundColor: UI.surface },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: UI.greenSoft, alignItems: 'center', justifyContent: 'center' },
});
