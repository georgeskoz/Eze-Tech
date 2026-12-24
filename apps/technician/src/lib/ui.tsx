import Ionicons from '@expo/vector-icons/Ionicons';
import { BRAND, t } from '@eze/client';
import { type ComponentProps, createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Keyboard,
  type HostInstance,
  type KeyboardEvent,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

/** Design tokens shared by every screen (old Eze Tech yellow + green, modern spacing). */
export const UI = {
  ...BRAND,
  background: '#F4F7F3',
  yellow: '#F5D547',
  yellowSoft: '#FDF7D6',
  greenSoft: '#EAF4E8',
  greenDark: '#3B7A36',
  line: '#E1E8E2',
  /** From Georges' 2026 screens: dark green header, round buttons and grey-green text on it, pale green icon tiles. */
  forest: '#1E5A3A',
  forestLight: '#3C7055',
  onForest: '#C5D6CC',
  mint: '#E7F4EA',
  /** The Pro app's own dark header, so nobody mixes up the two apps. */
  night: '#111B15',
  nightSoft: '#28322C',
  onNight: '#B9C4BC',
  radius: 16,
};

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({ name, size = 22, color = UI.ink }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

/** Saved places called Home or Office get their own icon. */
export const placeIcon = (label: string | null): IconName => (/home|maison|domicile/i.test(label ?? '') ? 'home-outline' : /office|work|bureau|travail/i.test(label ?? '') ? 'business-outline' : 'bookmark-outline');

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
export function Page({ children, footer, top, header = false, tab = false, bleed = false, refresh }: { /** Pull down to refresh. */ refresh?: { busy: boolean; run: () => void }; children: ReactNode; footer?: ReactNode; /** A <TopBar> that stays put above the scrolling part. */ top?: ReactNode; header?: boolean; tab?: boolean; /** The top part (a <NightHead>) colours the status bar area itself. */ bleed?: boolean }) {
  // A screen inside the bottom tabs: the tab bar already covers the bottom edge.
  const edges = tab ? (header || bleed ? [] : ['top']) : header ? ['bottom'] : bleed ? ['bottom'] : ['top', 'bottom'];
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
        {top}
        <RevealContext.Provider value={reveal}>
          <ScrollView
            ref={scroll}
            refreshControl={refresh ? <RefreshControl refreshing={refresh.busy} onRefresh={refresh.run} /> : undefined}
            contentContainerStyle={[styles.page, top ? { paddingTop: 6 } : null]}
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

/** Yellow wrench tile and the name, on the dark header. */
function BrandMark() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: UI.yellow, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="build" size={22} />
      </View>
      <Text style={{ fontSize: 24, fontWeight: '800', color: '#fff' }}>Eze-Tech <Text style={{ color: UI.yellow }}>Pro</Text></Text>
    </View>
  );
}

/** Dark top with the brand and a big title, for the screens before you are signed in. Use with <Page bleed top={...}>. */
export function NightHead({ title, subtitle, onBack, right, children }: { title: string; subtitle: string; onBack?: () => void; right?: ReactNode; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  return (
    <View style={{ backgroundColor: UI.night, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, paddingTop: insets.top + 16, paddingHorizontal: 26, paddingBottom: 26, gap: 14, marginBottom: 14 }}>
      {focused ? <StatusBar style="light" /> : null}
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('Back')}
          onPress={onBack}
          style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, backgroundColor: UI.nightSoft, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
        >
          <Icon name="chevron-back" color="#fff" />
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <BrandMark />
        {right}
      </View>
      <Text accessibilityRole="header" style={{ fontSize: 32, lineHeight: 38, fontWeight: '800', color: '#fff' }}>{title}</Text>
      <Text style={{ fontSize: 16, lineHeight: 23, color: UI.onNight }}>{subtitle}</Text>
      {children}
    </View>
  );
}

/** Big round icon with a title and a line of explanation, at the top of a step. */
export function Hero({ icon, title, subtitle }: { icon: IconName; title: string; subtitle?: string }) {
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
      <View style={styles.heroIcon}>
        <Icon name={icon} size={42} color={UI.forest} />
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
  const bg = { primary: UI.forest, green: UI.forest, secondary: UI.surface, ghost: 'transparent', danger: UI.surface }[variant];
  const fg = { primary: '#fff', green: '#fff', secondary: UI.ink, ghost: UI.greenDark, danger: UI.danger }[variant];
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
          <Text style={[styles.buttonText, { color: fg, textAlign: 'center', flexShrink: 1 }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

export function Field({ label, hint, icon, ...props }: TextInputProps & { label?: string; hint?: string; /** Shown inside the box, on the left. */ icon?: IconName }) {
  const reveal = useContext(RevealContext);
  const wrap = useRef<HostInstance>(null);
  return (
    <View ref={wrap} style={{ gap: 6 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          placeholderTextColor={UI.muted}
          {...props}
          onFocus={(e) => {
            props.onFocus?.(e);
            reveal?.(wrap.current);
          }}
          style={[styles.input, props.multiline && { minHeight: 110, textAlignVertical: 'top' }, icon && { paddingLeft: 48 }, props.style]}
        />
        {icon ? <View pointerEvents="none" style={{ position: 'absolute', left: 16 }}><Icon name={icon} size={20} color={UI.muted} /></View> : null}
      </View>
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
      style={[styles.chip, selected && { backgroundColor: UI.forest, borderColor: UI.forest }]}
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

/** Progress bar for a wizard: "Step 2 of 5", with optional tags on the right (what to do, or what was picked so far). */
export function Steps({ current, total, label, tags }: { current: number; total: number; label?: string; tags?: string[] }) {
  return (
    <View style={{ gap: tags ? 12 : 6 }}>
      {tags ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: UI.forest }}>{label}</Text>
          <View style={{ flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
            {tags.map((x) => (
              <View key={x} style={{ borderWidth: 1, borderColor: UI.line, borderRadius: 11, paddingVertical: 5, paddingHorizontal: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: UI.ink }}>{x}</Text>
              </View>
            ))}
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

/** A choice in a list, with the mark on the right: round for one answer, square for several. An icon tile is optional. */
export function Choice({ label, detail, right, selected, onPress, multi, icon }: { label: string; detail?: string; right?: string; icon?: IconName; selected: boolean; onPress: () => void; multi?: boolean }) {
  return (
    <Pressable
      accessibilityRole={multi ? 'checkbox' : 'radio'}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, selected && { borderColor: UI.forest }, pressed && { opacity: 0.85 }]}
    >
      {icon ? (
        <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} color={UI.forest} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 16, fontWeight: selected ? '700' : '600', color: UI.ink }}>{label}</Text>
        {detail ? <Text style={styles.hint}>{detail}</Text> : null}
      </View>
      {right ? <Text style={{ fontSize: 16, fontWeight: '800', color: UI.ink }}>{right}</Text> : null}
      <Icon name={multi ? (selected ? 'checkbox' : 'square-outline') : selected ? 'radio-button-on' : 'radio-button-off'} size={26} color={selected ? UI.forest : '#B4C2B8'} />
    </Pressable>
  );
}

/** Top of a step: round back button, title and a grey line under it ("Computers › Desktop"). */
export function TopBar({ title, subtitle, onBack, back = true, middle, right }: { /** At the far right, e.g. a status. */ right?: ReactNode; title: string; subtitle?: string; onBack?: () => void; /** false on the main tabs, which have nowhere to go back to. */ back?: boolean; /** Shown between the button and the title, e.g. a photo. */ middle?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 12 }}>
      {back ? <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('Back')}
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
        style={({ pressed }) => ({ width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: UI.line, backgroundColor: UI.surface, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}
      >
        <Icon name="chevron-back" size={22} />
      </Pressable> : null}
      {middle}
      <View style={{ flex: 1, gap: 2 }}>
        <Text accessibilityRole="header" numberOfLines={2} style={{ fontSize: 22, fontWeight: '800', color: UI.ink }}>{title}</Text>
        {subtitle ? <Text numberOfLines={1} style={{ fontSize: 15, color: UI.muted }}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/** Small grey box: "Distance / 3.2 km". */
export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: UI.background, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12 }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: UI.muted }}>{label}</Text>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 15, fontWeight: '800', color: UI.ink }}>{value}</Text>
    </View>
  );
}

/** Two or three views side by side ("Active | History | Receipts"). */
export function Segments<T extends string>({ value, options, onChange }: { value: T; options: { value: T; text: string }[]; onChange: (v: T) => void }) {
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, borderRadius: 18, backgroundColor: UI.line }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={{ flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? UI.surface : 'transparent' }}
          >
            <Text style={{ fontSize: 15, fontWeight: '700', color: on ? UI.ink : UI.muted }}>{o.text}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** "Step 2 of 5" card with what was picked so far on the right. */
export function StepCard({ step, tags }: { step: number; tags: (string | null | undefined)[] }) {
  const shown = tags.filter((x): x is string => !!x);
  return (
    <Card>
      <Steps current={step - 1} total={5} label={t('Step {n} of {total}', { n: step, total: 5 })} tags={shown} />
    </Card>
  );
}

/** A panel that slides up from the bottom, over the screen. */
export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20,48,27,0.5)' }}>
        <SafeAreaView edges={['bottom']} style={{ backgroundColor: UI.surface, borderTopLeftRadius: 36, borderTopRightRadius: 36 }}>
          <View accessibilityViewIsModal style={{ padding: 22, gap: 14 }}>
            <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: UI.line }} />
            {children}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

/** A box that opens a list to pick one answer from (country, province). */
export function Select({ label, value, options, onChange }: { label: string; value: string | null; options: { value: string; text: string }[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const picked = options.find((o) => o.value === value);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={picked ? `${label}, ${picked.text}` : label}
        onPress={() => {
          Keyboard.dismiss();
          setOpen(true);
        }}
        style={[styles.input, { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54 }]}
      >
        <Text style={{ flex: 1, fontSize: 17, color: picked ? UI.ink : UI.muted }}>{picked?.text ?? t('Choose')}</Text>
        <Icon name="chevron-down" size={18} color={UI.muted} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)}>
        <Text style={styles.title}>{label}</Text>
        <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
          {options.map((o) => (
            <Choice key={o.value} label={o.text} selected={o.value === value} onPress={() => {
              onChange(o.value);
              setOpen(false);
            }} />
          ))}
        </ScrollView>
        <Button label={t('Close')} variant="secondary" onPress={() => setOpen(false)} />
      </Sheet>
    </View>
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

export function Avatar({ name, size = 64, uri, soft }: { name?: string | null; size?: number; uri?: string | null; /** Pale green instead of yellow (technicians). */ soft?: boolean }) {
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
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: soft ? UI.mint : UI.yellow, alignItems: 'center', justifyContent: 'center' }}>
      {initials ? <Text style={{ fontSize: size * 0.38, fontWeight: '800', color: soft ? UI.forest : UI.ink }}>{initials}</Text> : <Icon name="person" size={size * 0.5} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UI.background, padding: 20, gap: 14 },
  page: { padding: 22, gap: 16, paddingBottom: 40, flexGrow: 1 },
  footer: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 14, gap: 10, backgroundColor: UI.background, borderTopWidth: 1, borderTopColor: UI.line },
  heroIcon: { width: 96, height: 96, borderRadius: 48, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' },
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
  rowIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: UI.mint, alignItems: 'center', justifyContent: 'center' },
});
