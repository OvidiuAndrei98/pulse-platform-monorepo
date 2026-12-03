import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform, Pressable, StyleSheet } from 'react-native';
import { Pause, Play } from 'lucide-react-native';
import { useIsFocused } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { Event } from '../data/events';
import { HeroCard } from './EventCard';
import { VisiblePromotion, trackPromotion } from './VisiblePromotion';
import { usePreferences } from '../usePreferences';
import { useReducedMotionPreference } from './useReducedMotionPreference';
import { promotionIsCurrent } from '@packages/app-core/events/promotions';

type Promotion = { key?: string; campaignId?: string; event: Event; endsAt?: string | null; label?: 'promoted' | 'live' | 'tonight' | 'upcoming'; soldOut?: boolean };
const identity = (slide: Promotion) => slide.key ?? slide.campaignId ?? slide.event.id;
const labels = { promoted: 'promotions.sponsored', live: 'common.liveNow', tonight: 'home.tonight', upcoming: 'home.upcoming' };
const StableHeroCard = React.memo(HeroCard);

export function PromotionHero({ items, onOpen, refreshKey = 0, refreshing = false, local = false, covered = false }: {
  items: Promotion[];
  onOpen: (event: Event) => void;
  refreshKey?: number;
  refreshing?: boolean;
  local?: boolean;
  covered?: boolean;
}) {
  const [selected, setSelected] = useState<string>();
  const [interacting, setInteracting] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const focused = useIsFocused();
  const { copy } = usePreferences('copy');
  const reduced = useReducedMotionPreference();
  const [paused, setPaused] = useState(false), [visible, setVisible] = useState(false);
  const [screenReader, setScreenReader] = useState(false);
  const visiting = focused && (!local || foreground);
  const previousVisit = useRef({ visiting, refreshKey });
  const visited = useRef(visiting), advancePending = useRef(false);
  const swiped = useRef(false);
  // Retain the selected campaign across refresh/reordering; fall back if it ends.
  const prior = useRef<{ key?: string; index: number; keys: string[]; artwork: number }>({ index: 0, keys: [], artwork: 0 });
  const found = items.findIndex(item => identity(item) === selected);
  const keys = items.map(identity);
  const removed = prior.current.key && !keys.includes(prior.current.key);
  const nextSurvivor = removed ? [...prior.current.keys.slice(prior.current.index + 1), ...prior.current.keys.slice(0, prior.current.index)]
    .find(key => keys.includes(key)) : undefined;
  const index = found >= 0 ? found : local && nextSurvivor ? keys.indexOf(nextSurvivor) : 0;
  const active = items[index];
  const activeKey = active && identity(active);
  const artwork = prior.current.artwork + Number(!!local && !!removed);
  useEffect(() => {
    if (activeKey) {
      prior.current = { key: activeKey, index, keys, artwork };
      if (local && found < 0) setSelected(activeKey);
    }
  }, [activeKey, index, artwork, local, found, items]);
  const go = useCallback((direction: number) => {
    if (items.length < 2) return;
    setSelected(current => {
      const currentIndex = items.findIndex(item => identity(item) === current);
      const position = currentIndex < 0 ? index : currentIndex;
      return identity(items[(position + direction + items.length) % items.length]!);
    });
  }, [items, index]);

  useEffect(() => {
    if (!local || Platform.OS === 'web') return;
    let active = true;
    void AccessibilityInfo.isScreenReaderEnabled().then(value => { if (active) setScreenReader(value); });
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => { active = false; sub.remove(); };
  }, [local]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    const previous = previousVisit.current;
    previousVisit.current = { visiting, refreshKey };
    // One advance per return or completed pull-to-refresh, never on mount or
    // ordinary data updates. A refresh completed while away waits for return.
    if (visiting && ((!previous.visiting && visited.current) || previous.refreshKey !== refreshKey)) advancePending.current = true;
    if (visiting) visited.current = true;
    if (visiting && advancePending.current && items.length && !refreshing && !covered) {
      advancePending.current = false;
      if (!paused && !screenReader && !keyboardFocused && !(local && (reduced || removed))) go(1);
    }
  }, [visiting, refreshKey, refreshing, covered, items.length, paused, screenReader, keyboardFocused, local, reduced, removed, go]);
  useEffect(() => {
    if (items.length < 2 || refreshing || interacting || hovered || keyboardFocused || !focused || !foreground ||
      (local && (!visible || paused || reduced || screenReader || covered))) return;
    const timer = setTimeout(() => go(1), local ? 5000 : 4500);
    return () => clearTimeout(timer);
  }, [activeKey, items.length, refreshing, interacting, hovered, keyboardFocused, focused, foreground, local, visible, paused, reduced, screenReader, covered, go]);

  // Recognize a horizontal swipe, without translating the card. Vertical
  // gestures remain with Home's ScrollView and its pull-to-refresh control.
  const swipe = Gesture.Pan()
    .enabled(items.length > 1)
    .activeOffsetX([-18, 18])
    .failOffsetY([-12, 12])
    .runOnJS(true)
    .onBegin(() => setInteracting(true))
    .onStart(() => { swiped.current = true; })
    .onEnd(({ translationX }) => {
      if (Math.abs(translationX) >= 45) go(translationX < 0 ? 1 : -1);
    })
    .onFinalize(() => setInteracting(false));

  if (!active) return null;
  return (
    <VisiblePromotion campaignId={active.campaignId} onVisibilityChange={local ? setVisible : undefined} enabled={!covered && foreground}
      until={local ? Math.min(Date.parse(active.event.endTime), active.endsAt ? Date.parse(active.endsAt) : Infinity) : undefined}
      style={{ marginTop: 24, marginHorizontal: 20 }}>
      <GestureDetector gesture={swipe} touchAction="pan-y">
        <Pressable
          testID="promotion-hero"
          accessibilityRole="button"
          accessibilityLabel={active.event.title}
          onPressIn={() => { swiped.current = false; setInteracting(true); }}
          onPressOut={() => setInteracting(false)}
          onHoverIn={() => setHovered(true)}
          onHoverOut={() => setHovered(false)}
          onFocus={event => setKeyboardFocused(!local || Platform.OS !== 'web' ||
            !!(event.currentTarget as unknown as HTMLElement).matches?.(':focus-visible'))}
          onBlur={() => setKeyboardFocused(false)}
          onPress={() => {
            if (swiped.current || covered || (local && (!focused || AppState.currentState !== 'active' ||
              !promotionIsCurrent({ event: active.event, endsAt: active.endsAt ?? undefined }, Date.now())))) return;
            trackPromotion(active.campaignId, 'click');
            onOpen(active.event);
          }}
        >
          <StableHeroCard event={active.event} artworkGroup={local ? artwork : undefined}
            context={active.label ? [copy(labels[active.label]), ...(active.soldOut ? [copy('checkout.soldOut')] : [])].join(' · ') : undefined} />
        </Pressable>
      </GestureDetector>
      {local && Platform.OS === 'web' && items.length > 1 && !reduced && <Pressable testID="home-hero-pause" accessibilityRole="button"
        accessibilityLabel={copy(paused ? 'localHome.resume' : 'localHome.pause')} onFocus={event =>
          setKeyboardFocused(!!(event.currentTarget as unknown as HTMLElement).matches?.(':focus-visible'))}
        onBlur={() => setKeyboardFocused(false)} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
        onPress={() => setPaused(v => !v)} style={styles.pause}>
        {paused ? <Play size={16} color="white" /> : <Pause size={16} color="white" />}
      </Pressable>}
    </VisiblePromotion>
  );
}
const styles = StyleSheet.create({
  pause: { position: 'absolute', top: 12, left: 12, width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
    backgroundColor: '#17171bc9', borderWidth: 1, borderColor: '#ffffff35', borderRadius: 20 },
});
