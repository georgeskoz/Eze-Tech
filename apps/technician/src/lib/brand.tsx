import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Animated, Image, Text, View } from 'react-native';
import { UI } from '@/lib/ui';

/** Deep brand green used behind the logo on the splash, welcome and sign-in screens. */
export const DEEP = '#14301B';

/** The round Eze Tech mark on a white disc, gently fading and scaling in. */
export function MarkBadge({ size = 96 }: { size?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(v, { toValue: 1, useNativeDriver: true, friction: 6, tension: 60 }).start();
  }, [v]);
  return (
    <Animated.View
      style={{
        width: size, height: size, borderRadius: size / 2, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
        opacity: v, transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }],
        shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
      }}
    >
      <Image source={require('../../assets/mark.png')} style={{ width: size * 0.7, height: size * 0.7 }} resizeMode="contain" accessibilityLabel="Eze Tech" />
    </Animated.View>
  );
}

/** "eze-tech PRO" word mark in brand colours, for dark backgrounds. */
export function WordMark({ size = 30 }: { size?: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ fontSize: size, fontWeight: '300', letterSpacing: 0.5 }}>
        <Text style={{ color: UI.yellow }}>eze</Text>
        <Text style={{ color: '#fff' }}>-</Text>
        <Text style={{ color: '#7CC274' }}>tech</Text>
      </Text>
      <View style={{ backgroundColor: UI.yellow, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2 }}>
        <Text style={{ color: DEEP, fontWeight: '900', fontSize: size * 0.42, letterSpacing: 1 }}>PRO</Text>
      </View>
    </View>
  );
}

/** Dark rounded header with soft brand-colour circles behind the content (used on welcome and sign-in). */
export function BrandPanel({ children, minHeight = 260 }: { children: ReactNode; minHeight?: number }) {
  return (
    <View style={{ backgroundColor: DEEP, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, overflow: 'hidden', minHeight, paddingHorizontal: 24, paddingBottom: 28 }}>
      <View style={{ position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: UI.yellow, opacity: 0.13, top: -90, right: -70 }} />
      <View style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: UI.green, opacity: 0.35, bottom: -80, left: -60 }} />
      {children}
    </View>
  );
}
