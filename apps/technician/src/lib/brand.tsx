import { useEffect, useRef } from 'react';
import { Animated, Image } from 'react-native';

/** Deep brand green used behind the logo on the splash screen. */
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
