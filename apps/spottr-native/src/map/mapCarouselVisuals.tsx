import React, { memo, useState } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronUp, Layers } from 'lucide-react-native';
import { MAP_CARD_HEIGHT } from '@packages/app-core/events/map/carouselGestures';
import type { Event } from '../data/events';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { EventImage } from '../ui/common';

export type MapCarouselProps = {
  events: Event[];
  activeIndex: number;
  width: number;
  bottom: number;
  insetLeft: number;
  insetRight: number;
  height: number;
  initiallyCollapsed: boolean;
  pinRevision: number;
  onCollapsed: (value: boolean) => void;
  onSelect: (id: string, focus: boolean) => void;
  onOpen: (event: Event) => void;
};

export function mapCarouselHeight(fontScale: number) {
  return MAP_CARD_HEIGHT + Math.ceil(Math.max(0, fontScale - 1) * 112);
}

export function MapCarouselPillLabel({ label }: { label: string }) {
  return <View style={styles.label}>
    <Layers size={16} color="#e2e2e7" />
    <Text numberOfLines={1} style={styles.labelText}>{label}</Text>
    <ChevronUp size={15} color="#e2e2e7" />
  </View>;
}

const NativePoster = memo(function NativePoster({ uri, reduced }: { uri?: string; reduced: boolean }) {
  const [unavailable, setUnavailable] = useState<string>();
  if (!uri || unavailable === uri) return <View testID="event-artwork" style={[StyleSheet.absoluteFill, { backgroundColor: colors.raised }]} />;
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} testID="event-artwork" contentFit="cover"
    transition={reduced ? 0 : 180} cachePolicy="memory-disk" draggable={false} recyclingKey={uri} onError={() => setUnavailable(uri)} />;
});

export const MapCarouselPhoto = memo(function MapCarouselPhoto({ uri, avoidWorklets = false, reduced = false }: { uri?: string; avoidWorklets?: boolean; reduced?: boolean }) {
  return <>
    {avoidWorklets ? <NativePoster uri={uri} reduced={reduced} /> : <EventImage uri={uri} fallback="neutral" style={StyleSheet.absoluteFill} />}
    <LinearGradient colors={['#10101400', '#10101408', '#101014b8', '#101014']} locations={[0, .25, .66, 1]} style={StyleSheet.absoluteFill} />
  </>;
});

export function MapCarouselDetails({ title, date, location }: { title: string; date: string; location?: string | null }) {
  return <>
    <Text numberOfLines={2} style={styles.title}>{title}</Text>
    <Text numberOfLines={1} style={styles.date}>{date}</Text>
    {!!location && <Text numberOfLines={1} style={styles.location}>{location}</Text>}
  </>;
}

export const styles = StyleSheet.create({
  tray: { position: 'absolute', overflow: 'hidden' },
  slot: { position: 'absolute', bottom: 0, alignItems: 'center', justifyContent: 'flex-end' },
  shell: { position: 'absolute', bottom: 0, transformOrigin: 'center bottom' },
  shadow: { ...StyleSheet.absoluteFill, boxShadow: '0 4px 14px #0008' },
  mask: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  materialFrame: { position: 'absolute', bottom: 0, transformOrigin: 'center bottom', boxShadow: '0 4px 14px #0008' },
  material: { ...StyleSheet.absoluteFill, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
  solidMaterial: { backgroundColor: '#1c1c1e' },
  content: { position: 'absolute', alignSelf: 'center', bottom: 0, transformOrigin: 'center bottom', backgroundColor: '#242429' },
  copy: { position: 'absolute', bottom: 13, left: 15, right: 15, gap: 2 },
  title: { fontSize: 20, fontWeight: '700', color: '#fff' },
  date: { fontSize: 14, fontWeight: '500', color: '#f0f0f3' },
  location: { fontSize: 13, color: '#d3d3d9' },
  rim: { ...StyleSheet.absoluteFill, borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff35' },
  cardAction: { ...StyleSheet.absoluteFill },
  toggle: { position: 'absolute', bottom: 0, zIndex: 2 },
  togglePress: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  togglePressed: { opacity: .8 },
  pillCopy: { position: 'absolute', bottom: 0, justifyContent: 'center' },
  measure: { position: 'absolute', opacity: 0, alignSelf: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 11 },
  labelText: { color: '#f8f8fa', fontSize: 15, fontWeight: '600', flexShrink: 1 },
  focus: { outlineColor: '#fff', outlineOffset: -3, outlineWidth: 2, outlineStyle: 'solid' } as ViewStyle,
});
