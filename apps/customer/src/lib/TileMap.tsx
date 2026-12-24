import { t } from '@eze/client';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, PanResponder, Pressable, Text, View, type ViewStyle } from 'react-native';
import { Icon, type IconName, UI } from '@/lib/ui';

/**
 * A small street map made of picture tiles, drawn by the app itself: no map key and no extra phone software needed.
 * Tiles come from OpenStreetMap, which is fine for testing. TODO(georges): before launch, set EXPO_PUBLIC_MAP_TILES to a
 * paid tile service (OpenStreetMap's own server doesn't allow heavy use) or move to Google Maps once that key exists.
 */
const TILES = process.env.EXPO_PUBLIC_MAP_TILES ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const SIZE = 256;
const MIN_ZOOM = 9;
const MAX_ZOOM = 18;

export interface LatLng {
  lat: number;
  lng: number;
}
export interface Pin extends LatLng {
  icon: IconName;
  tone?: 'forest' | 'yellow' | 'ink';
  label: string;
}

const toPx = (p: LatLng, z: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  const world = SIZE * 2 ** z;
  return { x: ((p.lng + 180) / 360) * world, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world };
};
const toLatLng = (x: number, y: number, z: number): LatLng => {
  const world = SIZE * 2 ** z;
  const n = Math.PI - (2 * Math.PI * y) / world;
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: (x / world) * 360 - 180 };
};

/** Center and zoom that show every pin. */
function fit(pins: LatLng[], w: number, h: number): { center: LatLng; zoom: number } {
  for (let z = 16; z >= MIN_ZOOM; z--) {
    const px = pins.map((p) => toPx(p, z));
    const xs = px.map((p) => p.x);
    const ys = px.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    if ((x1 - x0 <= w - 90 && y1 - y0 <= h - 110) || z === MIN_ZOOM) return { center: toLatLng((x0 + x1) / 2, (y0 + y1) / 2, z), zoom: z };
  }
  return { center: pins[0]!, zoom: 14 };
}

/** Give `center` and `onMove` for a map the customer drags to choose a spot; give only `pins` for one that shows them all. */
export function TileMap({ center: given, onMove, pins = [], style, children }: { center?: LatLng; onMove?: (p: LatLng) => void; pins?: Pin[]; style?: ViewStyle; children?: ReactNode }) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [drag, setDrag] = useState<LatLng | null>(null);
  const [zoom, setZoom] = useState(17);
  const fitted = useMemo(() => (!given && pins.length && box.w ? fit(pins, box.w, box.h) : null), [given, pins, box]);
  const z = fitted?.zoom ?? zoom;
  const center = drag ?? given ?? fitted?.center;

  // The finger handlers are created once, so they read the latest values from here.
  const now = useRef({ center, z, onMove });
  now.current = { center, z, onMove };
  useEffect(() => setDrag(null), [given?.lat, given?.lng]);
  const start = useRef({ x: 0, y: 0 });
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_e, g) => !!now.current.onMove && Math.abs(g.dx) + Math.abs(g.dy) > 4,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        if (now.current.center) start.current = toPx(now.current.center, now.current.z);
      },
      onPanResponderMove: (_e, g) => setDrag(toLatLng(start.current.x - g.dx, start.current.y - g.dy, now.current.z)),
      onPanResponderRelease: (_e, g) => now.current.onMove?.(toLatLng(start.current.x - g.dx, start.current.y - g.dy, now.current.z)),
    }),
  ).current;

  const tiles: ReactNode[] = [];
  let left = 0;
  let top = 0;
  if (center && box.w) {
    const c = toPx(center, z);
    left = c.x - box.w / 2;
    top = c.y - box.h / 2;
    const count = 2 ** z;
    for (let x = Math.floor(left / SIZE); x * SIZE < left + box.w; x++) {
      for (let y = Math.floor(top / SIZE); y * SIZE < top + box.h; y++) {
        if (y < 0 || y >= count) continue;
        const uri = TILES.replace('{z}', String(z)).replace('{x}', String(((x % count) + count) % count)).replace('{y}', String(y));
        tiles.push(
          <Image key={`${z}/${x}/${y}`} source={{ uri, headers: { 'User-Agent': 'EzeTech/1.0 (net.ezetech.customer)' } }} style={{ position: 'absolute', left: x * SIZE - left, top: y * SIZE - top, width: SIZE, height: SIZE }} />,
        );
      }
    }
  }
  const zoomBy = (n: number) => setZoom((v) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v + n)));
  const round = (icon: IconName, label: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, backgroundColor: UI.surface, borderWidth: 1, borderColor: UI.line, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 })}>
      <Icon name={icon} />
    </Pressable>
  );
  return (
    <View style={[{ overflow: 'hidden', backgroundColor: '#E4EAE1' }, style]} onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      <View {...pan.panHandlers} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} accessible={!!onMove} accessibilityLabel={onMove ? t('Map. Drag it to move the pin.') : t('Map')}>
        {tiles}
        {center && box.w ? pins.map((p) => {
          const at = toPx(p, z);
          const bg = p.tone === 'yellow' ? UI.yellow : p.tone === 'ink' ? UI.ink : UI.forest;
          return (
            <View key={p.label} accessible accessibilityLabel={p.label} style={{ position: 'absolute', left: at.x - left - 19, top: at.y - top - 19, width: 38, height: 38, borderRadius: 19, borderWidth: 3, borderColor: '#fff', backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={p.icon} size={17} color={p.tone === 'yellow' ? UI.ink : '#fff'} />
            </View>
          );
        }) : null}
        {onMove && center ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: box.w / 2 - 22, top: box.h / 2 - 58, alignItems: 'center' }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: UI.forest, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="cube" size={20} color={UI.yellow} />
            </View>
            <View style={{ width: 4, height: 14, backgroundColor: UI.forest, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }} />
          </View>
        ) : null}
      </View>
      {onMove ? (
        <View style={{ position: 'absolute', right: 12, top: 12, gap: 8 }}>
          {round('add', t('Zoom in'), () => zoomBy(1))}
          {round('remove', t('Zoom out'), () => zoomBy(-1))}
        </View>
      ) : null}
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL('https://www.openstreetmap.org/copyright')} style={{ position: 'absolute', left: 6, bottom: 6, backgroundColor: 'rgba(255,255,255,0.85)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}>
        <Text style={{ fontSize: 11, color: UI.ink }}>{t('© OpenStreetMap contributors')}</Text>
      </Pressable>
      {children}
    </View>
  );
}
