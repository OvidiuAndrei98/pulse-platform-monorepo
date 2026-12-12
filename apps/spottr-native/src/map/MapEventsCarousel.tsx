import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewInstance, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, runOnJS, runOnUI, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { createCarouselCatalogue, carouselAxis, carouselCardTap, carouselNeedsSettle, carouselNeighborReveal, carouselPresentationSpring, carouselRailWindow, carouselRebase, carouselReleaseTarget, clampCarousel, isIPhoneBrowser, mapCardPresentation, MAP_CARD_GAP, MAP_CARD_MAX_VIEWPORT, MAP_CARD_PADDING, MAP_CARD_PEEK, MAP_CARD_SETTLE_LIMIT, MAP_PILL_HEIGHT, MAP_RAIL_SPRING } from '@packages/app-core/events/map/carouselGestures';
import { continuousCornerPath } from '@packages/app-core/navigation/continuousCornerPath';
import { attachMapCarouselPointer, type MapCarouselPointerCallbacks } from '@packages/browser-core/maps/carouselPointer';
import { formatDate, type Event } from '../data/events';
import { usePreferences } from '../usePreferences';
import { GlassSurface, supportsLiquidGlass } from '../ui/GlassSurface';
import { TabBarSurfaceFallback } from '../navigation/TabBarSurfaceFallback';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
import { mapTraceEnvironment, nextMapTraceInstance, traceFlatMapSurface, traceMapTransitions, writeMapTrace } from './mapTransitionTrace';

import { MAP_CAROUSEL_SHADOW_SPACE, MapCarouselDetails, MapCarouselPhoto, MapCarouselPillLabel as PillLabel, styles, type MapCarouselProps } from './mapCarouselVisuals';

const isWeb = Platform.OS === 'web';
const AnimatedGlassSurface = Animated.createAnimatedComponent(GlassSurface);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const continuous = Platform.OS === 'ios' && !Platform.isPad && !Platform.isTV;
const webIPhone = isWeb && typeof navigator !== 'undefined' && isIPhoneBrowser(navigator.userAgent);
const corner = continuous ? { borderCurve: 'continuous' as const } : undefined;
const pointerStyle = isWeb ? { touchAction: 'none' } as ViewStyle : undefined;
const webGlass = {
  backgroundImage: 'linear-gradient(180deg, rgba(31,31,31,.48), rgba(26,26,26,.58), rgba(18,18,18,.7))',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  boxShadow: 'inset 0 1px 1px #ffffff1a, inset 0 -8px 16px #0006',
} as ViewStyle;
type DragOrigin = { progress: number; position: number; target: number };
type Axis = ReturnType<typeof carouselAxis>;

export function MapEventsCarousel({ events: incoming, activeIndex: requested, filterKey, width, bottom, insetLeft, insetRight, height, initiallyCollapsed, pinRevision, generalCount, onClosed, onCollapsed, onSelect, onOpen }: MapCarouselProps) {
  const { copy, language } = usePreferences('copy');
  const reduced = useReducedMotionPreference();
  const [solid, setSolid] = useState(false);
  // Only for accessibility and remembering the state if the tray unmounts.
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  useEffect(() => {
    if (isWeb && typeof window.matchMedia === 'function') {
      const preference = window.matchMedia('(prefers-reduced-transparency: reduce)');
      const update = () => setSolid(preference.matches);
      update();
      preference.addEventListener('change', update);
      return () => preference.removeEventListener('change', update);
    }
    if (Platform.OS !== 'ios') return;
    let active = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(value => {
      if (active) setSolid(value);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setSolid);
    return () => { active = false; subscription.remove(); };
  }, []);
  const { fontScale } = useWindowDimensions();
  const availableWidth = width - insetLeft - insetRight;
  const viewport = Number.isFinite(availableWidth) ? clampCarousel(availableWidth, 1, MAP_CARD_MAX_VIEWPORT) : 1;
  const cardWidth = Math.max(1, viewport - 2 * MAP_CARD_PADDING);
  const stride = cardWidth + MAP_CARD_GAP;
  const label = copy('eventMap.resultCount', { count: generalCount ?? incoming.length });
  const [labelWidth, setLabelWidth] = useState(148);
  const pillWidth = Math.min(cardWidth, labelWidth);
  const pillHeight = Math.max(MAP_PILL_HEIGHT, 22 + 20 * fontScale);
  const travel = Math.max(72, height - pillHeight);
  const progress = useSharedValue(Number(!initiallyCollapsed));
  const presentation = useDerivedValue(() => mapCardPresentation(progress.value, cardWidth, height, pillWidth, pillHeight, reduced));
  const target = useSharedValue(Number(!initiallyCollapsed));
  const targetRevision = useSharedValue(0);
  const position = useSharedValue(requested);
  const focal = useSharedValue(requested);
  const railTarget = useSharedValue(requested);
  const railManual = useSharedValue(false);
  const live = useSharedValue(true);
  const mounted = useRef(true);
  const revision = useSharedValue(0);
  const axis = useSharedValue<'vertical' | 'horizontal' | 'ignored' | null>(null);
  const start = useSharedValue({ position: requested, progress: Number(!initiallyCollapsed), target: Number(!initiallyCollapsed) });
  const ignorePress = useSharedValue(false);
  const toggle = useRef<ViewInstance>(null);
  const root = useRef<ViewInstance>(null);
  const pointerCallbacks = useRef<MapCarouselPointerCallbacks>(null!);
  const cardHasKeyboardFocus = useRef(false);
  const restoreCardFocus = useRef(false);
  const restoreAccessibilityFocus = useRef(false);
  const [catalogue] = useState(() => createCarouselCatalogue<Event>());
  const [, refreshCatalogue] = useState(0);
  const tracks=useMemo(()=>({axis,progress,target,railTarget,position}),[axis,progress,target,railTarget,position]);
  const {events,activeIndex}=catalogue.read(incoming,requested,pinRevision,filterKey,()=>carouselMoving(tracks));
  const publishIdle=useCallback(()=>{
    if(mounted.current && catalogue.pending)refreshCatalogue(v=>v+1);
  },[catalogue]);
  const order = useMemo(() => events.map(event => event.id), [events]);
  const orderKey = order.join(',');
  const last = order.length - 1;
  const synced = useSharedValue({ activeIndex, order, orderKey, pinRevision });
  const [windowIndex, setWindowIndex] = useState(activeIndex);
  const windowAnchor = useRef(activeIndex);
  const [traceInstance] = useState(nextMapTraceInstance);
  const trace = useCallback((phase: string, values: object) => writeMapTrace(traceInstance, phase, values), [traceInstance]);
  const followRail = useCallback((index: number) => {
    if (mounted.current && Math.abs(index - windowAnchor.current) > 1) {
      windowAnchor.current = index;
      setWindowIndex(index);
    }
  }, []);
  useAnimatedReaction(() => Math.round(position.value), (index, previous) => {
    if (live.value && index !== previous) runOnJS(followRail)(index);
  });
  useLayoutEffect(() => {
    mounted.current = true;
    live.value = true;
    if (traceMapTransitions) trace('mount', mapTraceEnvironment());
    return () => {
      mounted.current = false;
      live.value = false;
      cancelAnimation(progress);
      cancelAnimation(position);
      if (traceMapTransitions) trace('dispose', {});
    };
  }, [live, progress, position, trace]);
  const latest = useRef({ orderKey, order, onSelect, onCollapsed, onClosed, pinRevision, onOpen, events });
  latest.current = { orderKey, order, onSelect, onCollapsed, onClosed, pinRevision, onOpen, events };
  const openEvent = useCallback((index: number, id: string) => {
    const current = latest.current;
    const event = current.events[index];
    if (mounted.current && event?.id === id) current.onOpen(event);
  }, []);
  const commit = useCallback((index: number, version: string, token: number) => {
    const current = latest.current;
    const id = current.order[index];
    if (mounted.current && token === revision.value && version === current.orderKey && id) current.onSelect(id, true);
  }, [revision]);
  const publishClosed=useCallback((token:number,revision:number)=>{
    if(mounted.current && target.value===0 && token===targetRevision.value && latest.current.pinRevision===revision)latest.current.onClosed?.(revision);
  },[target,targetRevision]);
  const publishTarget = useCallback((next: number, token: number) => {
    if (!mounted.current || token !== targetRevision.value) return;
    if (isWeb && next === 1 && (toggle.current as unknown as HTMLElement | null)?.matches(':focus-visible')) restoreCardFocus.current = true;
    setCollapsed(next === 0);
    latest.current.onCollapsed(next === 0);
  }, [targetRevision]);
  useLayoutEffect(() => {
    if (collapsed) {
      if (isWeb && cardHasKeyboardFocus.current) toggle.current?.focus();
      if (restoreAccessibilityFocus.current && toggle.current) AccessibilityInfo.sendAccessibilityEvent(toggle.current, 'focus');
      restoreAccessibilityFocus.current = false;
    } else if (isWeb && restoreCardFocus.current) {
      restoreCardFocus.current = false;
      (root.current as unknown as HTMLElement | null)?.querySelector<HTMLElement>('[data-testid^="map-event-card-"][tabindex="0"]')?.focus({ preventScroll: true });
    }
  }, [activeIndex, collapsed]);
  const move = useCallback((next: number, source: string, velocity?: number) => {
    'worklet';
    if (!live.value) return;
    if (target.value !== next) {
      target.value = next;
      runOnJS(publishTarget)(next, ++targetRevision.value);
    } else if (velocity === undefined) {
      return;
    }
    // At an endpoint, a release velocity alone must not start another bounce.
    if (!carouselNeedsSettle(progress.value, next)) {
      cancelAnimation(progress);
      progress.value = next;
      if(next===0)runOnJS(publishClosed)(targetRevision.value,synced.value.pinRevision);
      return;
    }
    const transition = targetRevision.value, pin=synced.value.pinRevision;
    const eventId = synced.value.order[synced.value.activeIndex];
    if (traceMapTransitions) runOnJS(trace)('morph-start', { transition, source, eventId, next, progress: progress.value, velocity });
    const finish = (finished?: boolean) => {
      'worklet';
      if(finished && next===0 && live.value)runOnJS(publishClosed)(transition,pin);
      if (traceMapTransitions) runOnJS(trace)(finished ? 'morph-complete' : 'morph-cancel', { transition, eventId, next, progress: progress.value });
    };
    progress.value = reduced ? withTiming(next, { duration: 85 }, finish) : withSpring(next, {
      ...carouselPresentationSpring(next, velocity), overshootClamping: next === 0,
    }, finish);
  }, [target, targetRevision, progress, reduced, publishTarget, publishClosed, live, synced, trace]);
  const settle = useCallback((index: number, velocity = 0, notify = true) => {
    'worklet';
    if (!live.value || !Number.isInteger(index) || index < 0 || index > last) return;
    const token = ++revision.value;
    railTarget.value = index;
    railManual.value = notify;
    if (traceMapTransitions) runOnJS(trace)('rail-start', { token, eventId: order[index], position: position.value, velocity, notify });
    const complete = () => {
      'worklet';
      focal.value = index;
      if (notify) runOnJS(commit)(index, orderKey, token);
      if (traceMapTransitions) runOnJS(trace)('rail-complete', { token, eventId: order[index] });
    };
    if (reduced || !carouselNeedsSettle(position.value, index)) {
      position.value = index;
      complete();
      return;
    }
    position.value = withSpring(index, { ...MAP_RAIL_SPRING, velocity }, finished => {
      if (finished && live.value && token === revision.value) complete();
      else if (traceMapTransitions) runOnJS(trace)('rail-cancel', { token, eventId: order[index] });
    });
  }, [position, focal, revision, railTarget, railManual, reduced, commit, orderKey, order, last, live, trace]);
  const openRequested = useCallback((source: string, velocity?: number) => {
    'worklet';
    const index = synced.value.activeIndex;
    if (progress.value <= .04) {
      revision.value++;
      position.value = focal.value = railTarget.value = index;
      railManual.value = false;
    } else if (railTarget.value !== index) {
      settle(index, 0, false);
    }
    move(1, source, velocity);
  }, [synced, progress, revision, position, focal, railTarget, railManual, settle, move]);
  useLayoutEffect(() => {
    runOnUI((index: number, nextOrder: string[], nextKey: string, selection: number) => {
      if (!live.value || !nextOrder[index]) return;
      const previous = synced.value;
      const pin = selection !== previous.pinRevision;
      const changed = nextKey !== previous.orderKey;
      if (!pin && index === previous.activeIndex && !changed) return;
      synced.value = { activeIndex: index, order: nextOrder, orderKey: nextKey, pinRevision: selection };
      const vertical = axis.value === 'vertical';
      if (axis.value && (pin || !vertical)) axis.value = 'ignored';
      if (changed) {
        position.value = carouselRebase(position.value, previous.order, nextOrder, index);
        focal.value = Math.round(position.value);
        railTarget.value = -1;
        revision.value++;
      }
      if (pin) {
        if (traceMapTransitions) runOnJS(trace)('pin', { id: nextOrder[index], selection, target: target.value, progress: progress.value, position: position.value });
        openRequested('pin', vertical ? 0 : undefined);
      } else if (!vertical && railTarget.value !== index) {
        if (progress.value > .04) settle(index, 0, false);
        else position.value = focal.value = railTarget.value = index;
      }
    })(activeIndex, order, orderKey, pinRevision);
  }, [activeIndex, order, orderKey, pinRevision, position, focal, revision, railTarget, axis, synced, target, progress, openRequested, settle, live, trace]);

  const takeOver = useCallback((direction: Axis) => {
    'worklet';
    if (direction === 'vertical') {
      cancelAnimation(progress);
      focal.value = clampCarousel(Math.round(position.value), 0, last);
      settle(focal.value, 0, railManual.value);
    } else if (direction === 'horizontal') {
      revision.value++;
      cancelAnimation(position);
      railTarget.value = -1;
      railManual.value = false;
    }
  }, [progress, revision, focal, position, last, settle, railTarget, railManual]);
  const drag = useCallback((direction: Axis, origin: DragOrigin, dx: number, dy: number) => {
    'worklet';
    if (direction === 'vertical') progress.value = clampCarousel(origin.progress - dy / travel, 0, 1);
    if (direction === 'horizontal') {
      const page = clampCarousel(Math.round(origin.position), 0, last);
      position.value = clampCarousel(origin.position - dx / stride, Math.max(0, page - 1), Math.min(last, page + 1));
    }
  }, [progress, position, travel, stride, last]);
  const release = useCallback((direction: Axis, origin: DragOrigin, vx: number, vy: number, cancelled: boolean) => {
    'worklet';
    if (direction === 'horizontal') {
      const velocity = clampCarousel(-vx / stride, -5, 5);
      const destination = Math.round(cancelled ? origin.position : position.value + velocity * .12);
      const page = clampCarousel(Math.round(origin.position), 0, last);
      settle(clampCarousel(destination, Math.max(0, page - 1), Math.min(last, page + 1)), velocity);
    } else if (direction === 'vertical') {
      const velocity = -vy / travel;
      const next = cancelled ? origin.target : carouselReleaseTarget(origin, progress.value, velocity, travel);
      const source = cancelled ? 'drag-cancel' : 'drag-release';
      if (next === 1 && !railManual.value) openRequested(source, velocity);
      else move(next, source, velocity);
    }
  }, [stride, position, settle, last, travel, progress, openRequested, move, railManual]);
  const pan = useMemo(() =>
    Gesture.Pan().maxPointers(1).minDistance(8).shouldCancelWhenOutside(false)
      .onBegin(() => { axis.value = null; ignorePress.value = false; })
      .onUpdate(event => {
        if (axis.value === null) {
          ignorePress.value = true;
          axis.value = carouselAxis(event.translationX, event.translationY, target.value === 1 && progress.value >= .985 && last > 0);
          start.value = { position: position.value, progress: progress.value, target: target.value };
          takeOver(axis.value);
        }
        drag(axis.value, start.value, event.translationX, event.translationY);
      })
      .onEnd((event, success) => {
        if (axis.value) release(axis.value, start.value, success ? event.velocityX : 0, success ? event.velocityY : 0, !success);
        axis.value = null;
      })
      .onFinalize(() => {
        if (axis.value) release(axis.value, start.value, 0, 0, true);
        axis.value = null;
      }), [last, axis, ignorePress, start, target, progress, position, takeOver, drag, release]);
  pointerCallbacks.current = {
    read: () => ({
      position: position.value, progress: progress.value, target: target.value,
      command: pinRevision,
      horizontal: target.value === 1 && progress.value >= .985 && last > 0,
    }),
    start: origin => { axis.value = origin.axis; takeOver(origin.axis); },
    move: (origin, dx, dy) => drag(origin.axis, origin, dx, dy),
    finish: (origin, vx, vy, cancelled) => { release(origin.axis, origin, vx, vy, cancelled); axis.value = null; },
  };
  useLayoutEffect(() => {
    if (isWeb && root.current) return attachMapCarouselPointer(root.current as unknown as HTMLElement, () => pointerCallbacks.current);
  }, []);
  const showEvents = () => {
    runOnUI(() => {
      if (live.value && !ignorePress.value && target.value === 0) openRequested('tap');
    })();
  };
  const hideEvents = () => {
    restoreAccessibilityFocus.current = !isWeb;
    runOnUI(() => {
      if (target.value !== 1) return;
      focal.value = Math.round(position.value);
      settle(focal.value, 0, railManual.value);
      move(0, 'accessibility');
    })();
  };
  const changeCard = (delta: number) => {
    const next = clampCarousel(activeIndex + delta, 0, last);
    if (next === activeIndex) return;
    if (isWeb && cardHasKeyboardFocus.current) restoreCardFocus.current = true;
    runOnUI(() => {
      if (target.value === 1) settle(next);
    })();
  };
  const tapCard = (index: number, id: string) => {
    runOnUI((index: number, id: string) => {
      if (!live.value || target.value !== 1 || progress.value < .9 || axis.value || ignorePress.value ||
        synced.value.order[index] !== id) return;
      const action = carouselCardTap(index, position.value, railTarget.value);
      if (action === 'select') settle(index);
      if (action === 'open') runOnJS(openEvent)(index, id);
    })(index, id);
  };
  const pillCopy = useAnimatedStyle(() => ({ opacity: presentation.value.pillOpacity }));
  const materialFrame = useAnimatedStyle(() => {
    const { width, height, radius, settleScale } = presentation.value;
    return {
      left: (viewport - width) / 2,
      width, height, borderRadius: radius,
      transform: [{ translateX: (focal.value - position.value) * stride }, { scale: settleScale }],
    };
  });
  const materialCorners = useAnimatedStyle(() => ({ borderRadius: presentation.value.radius }));
  const materialShadow = useAnimatedStyle(() => ({ borderRadius: presentation.value.radius, opacity: presentation.value.shadowOpacity }));
  const fallbackMaterial = useAnimatedStyle(() => {
    const { width, height, radius, artworkOpacity } = presentation.value;
    return {
      borderRadius: radius,
      borderColor: `rgba(255,255,255,${.14 * (1 - artworkOpacity)})`,
      ...(webIPhone && { clipPath: `path("${continuousCornerPath(width, height, radius)}")` }),
    };
  });
  const nativeGlass = supportsLiquidGlass && !solid && !traceFlatMapSurface;
  const measureLabel = <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
    onLayout={event => setLabelWidth(Math.ceil(event.nativeEvent.layout.width))} style={styles.measure}>
    <PillLabel label={label} />
  </View>;
  const cards = carouselRailWindow(events.length, clampCarousel(windowIndex, 0, last), activeIndex);

  const module = <View ref={root} collapsable={false} pointerEvents="box-none" testID="map-events-tray"
      style={[styles.tray, { width: viewport, left: insetLeft + (width - insetLeft - insetRight - viewport) / 2, bottom: bottom - MAP_CAROUSEL_SHADOW_SPACE, height: height + Math.ceil(height * MAP_CARD_SETTLE_LIMIT) + 2 * MAP_CAROUSEL_SHADOW_SPACE }]}>
      {catalogue.pending && <FlushCatalogue tracks={tracks} onIdle={publishIdle}/>}
      <View pointerEvents="box-none" testID="map-events-stage" style={styles.stage}>
      <Animated.View pointerEvents="none" aria-hidden style={[styles.materialFrame, corner, materialFrame]}>
        <Animated.View testID="map-carousel-shadow" pointerEvents="none" aria-hidden style={[styles.shadow, corner, materialShadow]} />
        {nativeGlass ? <AnimatedGlassSurface testID="map-carousel-material" interactive={false} style={[StyleSheet.absoluteFill, materialCorners, corner]} />
          : <Animated.View testID="map-carousel-material" style={[styles.material, corner, solid || traceFlatMapSurface ? styles.solidMaterial : isWeb && webGlass, fallbackMaterial]}>
            {!solid && !traceFlatMapSurface && !isWeb && <TabBarSurfaceFallback style={StyleSheet.absoluteFill} />}
          </Animated.View>}
      </Animated.View>
      <View pointerEvents="box-none" testID="map-events-carousel" style={StyleSheet.absoluteFill}
        importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={collapsed} aria-hidden={collapsed}>
        {cards.map(index => events[index] && <MapCard key={events[index]!.id} event={events[index]!} index={index} selected={index === activeIndex}
          {...{ progress, presentation, position, focal, height, cardWidth, stride, collapsed, language }}
          label={copy('events.viewEvent')} previousLabel={copy('discovery.previous')} nextLabel={copy('discovery.next')}
          hideLabel={copy('eventMap.hideEvents')} onHide={hideEvents}
          hasPrevious={activeIndex > 0} hasNext={activeIndex < events.length - 1}
          onOpen={() => tapCard(index, events[index]!.id)}
          onStep={changeCard} onKeyboardFocus={focused => { cardHasKeyboardFocus.current = focused; }} />)}
      </View>
      <Animated.View pointerEvents={collapsed ? "box-none" : "none"} style={[styles.toggle, materialFrame]}>
        <Pressable ref={toggle} testID="map-carousel-toggle" accessibilityRole="button"
          accessibilityLabel={`${copy('eventMap.showEvents')}. ${label}`}
          disabled={!collapsed} focusable={collapsed} tabIndex={collapsed ? 0 : -1}
          aria-hidden={!collapsed} importantForAccessibility={collapsed ? 'yes' : 'no'}
          accessibilityState={{ expanded: !collapsed }} aria-expanded={!collapsed}
          onPress={showEvents} style={({ pressed }) => [styles.togglePress, pointerStyle, pressed && styles.togglePressed]}>
          <Animated.View pointerEvents="none" aria-hidden style={[styles.pillCopy, { width: pillWidth, height: pillHeight }, pillCopy]}>
            <PillLabel label={label} />
          </Animated.View>
        </Pressable>
      </Animated.View>
      {measureLabel}
      </View>
    </View>;
  return isWeb ? module : <GestureDetector gesture={pan}>{module}</GestureDetector>;
}

type Tracks = {
  axis: SharedValue<'vertical' | 'horizontal' | 'ignored' | null>;
  progress: SharedValue<number>; target: SharedValue<number>;
  railTarget: SharedValue<number>; position: SharedValue<number>;
};
function carouselMoving(tracks: Tracks) {
  'worklet';
  return tracks.axis.value === 'vertical' || tracks.axis.value === 'horizontal' ||
    tracks.progress.value !== tracks.target.value ||
    (tracks.railTarget.value >= 0 && tracks.position.value !== tracks.railTarget.value);
}
// This observer only exists during a deferred catalogue replacement.
function FlushCatalogue({tracks, onIdle}: {tracks: Tracks; onIdle: () => void}) {
  useAnimatedReaction(() => !carouselMoving(tracks), (idle, previous) => {
    if (idle && !previous) runOnJS(onIdle)();
  });
  return null;
}

function MapCard({ event, index, selected, progress, presentation, position, focal, height, cardWidth, stride, collapsed, language, label, previousLabel, nextLabel, hideLabel, hasPrevious, hasNext, onOpen, onHide, onStep, onKeyboardFocus }: {
  event: Event; index: number; selected: boolean;
  progress: SharedValue<number>; position: SharedValue<number>; focal: SharedValue<number>;
  presentation: SharedValue<ReturnType<typeof mapCardPresentation>>;
  height: number; cardWidth: number; stride: number;
  collapsed: boolean; language: 'ro' | 'en'; label: string; previousLabel: string; nextLabel: string; hideLabel: string;
  hasPrevious: boolean; hasNext: boolean;
  onOpen: () => void; onHide: () => void; onStep: (delta: number) => void; onKeyboardFocus: (focused: boolean) => void;
}) {
  const [focused, setFocused] = useState(false);
  const date = formatDate(event.startTime, language, true, { timeSeparator: ' · ' });
  const location = event.locationName || event.city;
  const frame = useAnimatedStyle(() => {
    const p = progress.value;
    const side = Math.sign(index - focal.value);
    const reveal = carouselNeighborReveal(p);
    return {
      opacity: side === 0 ? 1 : reveal,
      transform: [{ translateX: (index - position.value) * stride + side * (1 - reveal) * (MAP_CARD_PEEK + 6) }],
    };
  });
  const bounds = useDerivedValue(() => {
    const p = presentation.value;
    return index === focal.value
      ? { width: p.width, height: p.height, borderRadius: p.radius }
      : { width: cardWidth * p.scale, height: height * p.scale, borderRadius: 21 * p.scale };
  });
  const shell = useAnimatedStyle(() => ({
    ...bounds.value,
    transform: [{ scale: index === focal.value ? presentation.value.settleScale : 1 }],
  }));
  const clip = useAnimatedStyle(() => {
    const { width, height, borderRadius } = bounds.value;
    if (!webIPhone) return { borderRadius };
    return { borderRadius, clipPath: `path("${continuousCornerPath(width, height, borderRadius)}")` };
  });
  const content = useAnimatedStyle(() => ({
    opacity: presentation.value.artworkOpacity,
    transform: [{ scale: index === focal.value ? presentation.value.coverScale : presentation.value.scale }],
  }));
  const details = useAnimatedStyle(() => ({ opacity: presentation.value.detailsWithinArtwork }));
  const rimOpacity = useAnimatedStyle(() => ({
    opacity: presentation.value.artworkOpacity,
    borderRadius: bounds.value.borderRadius,
  }));
  const neighborShadow = useAnimatedStyle(() => ({
    opacity: index === focal.value ? 0 : presentation.value.shadowOpacity,
    borderRadius: bounds.value.borderRadius,
  }));
  const a11y = selected && !collapsed;
  return <Animated.View pointerEvents="box-none" style={[styles.slot, { width: cardWidth, height, left: MAP_CARD_PADDING }, frame]}>
    <Animated.View pointerEvents="box-none" style={[styles.shell, corner, shell]}>
      <Animated.View testID={`map-card-shadow-${event.id}`} pointerEvents="none" style={[styles.shadow, corner, neighborShadow]} />
      <Animated.View style={[styles.mask, corner, clip]} pointerEvents="box-none">
        <Animated.View pointerEvents="none" aria-hidden testID={`map-card-content-${event.id}`}
          style={[styles.content, { width: cardWidth, height }, content]}>
          <MapCarouselPhoto uri={event.bannerUrl} />
          <Animated.View testID={`map-card-copy-${event.id}`} style={[styles.copy, details]}>
            <MapCarouselDetails event={event} title={event.title} date={date} location={location} />
          </Animated.View>
        </Animated.View>
        <Pressable testID={'map-event-card-' + event.id} focusable={a11y} tabIndex={a11y ? 0 : -1}
          aria-hidden={!a11y} importantForAccessibility={a11y ? 'yes' : 'no'}
          accessibilityRole="button" accessibilityLabel={`${label}: ${event.title}. ${date}. ${location || ''}`}
          accessibilityActions={[
            ...(hasPrevious ? [{ name: 'previousEvent', label: previousLabel }] : []),
            ...(hasNext ? [{ name: 'nextEvent', label: nextLabel }] : []),
            { name: 'hideEvents', label: hideLabel },
          ]}
          onAccessibilityAction={e => {
            if (e.nativeEvent.actionName === 'nextEvent') onStep(1);
            if (e.nativeEvent.actionName === 'previousEvent') onStep(-1);
            if (e.nativeEvent.actionName === 'hideEvents') onHide();
          }}
          {...(isWeb ? { onKeyDown: (e: { nativeEvent: { key: string }; preventDefault: () => void; stopPropagation: () => void }) => {
            if (e.nativeEvent.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onHide();
            } else if (e.nativeEvent.key === 'ArrowRight' || e.nativeEvent.key === 'ArrowLeft') {
              e.preventDefault();
              onStep(e.nativeEvent.key === 'ArrowRight' ? 1 : -1);
            }
          }} : {})}
          onFocus={() => { setFocused(true); onKeyboardFocus(true); }} onBlur={() => { setFocused(false); onKeyboardFocus(false); }} onPress={onOpen}
          style={[styles.cardAction, pointerStyle, isWeb && focused && styles.focus]}>
        </Pressable>
        <Animated.View pointerEvents="none" style={[styles.rim, corner, webIPhone && styles.vectorRim, rimOpacity]}>
          {webIPhone && <IPhoneWebRim bounds={bounds} />}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  </Animated.View>;
}

/** CSS borders are circular even under a squircle clip. Use the same continuous
 * geometry as the photo mask, inset half the existing 1px web stroke. */
function IPhoneWebRim({ bounds }: { bounds: SharedValue<{ width: number; height: number; borderRadius: number }> }) {
  const path = useAnimatedProps(() => ({
    d: continuousCornerPath(bounds.value.width - 1, bounds.value.height - 1, bounds.value.borderRadius - .5),
  }));
  return <Svg width="100%" height="100%" pointerEvents="none" aria-hidden style={StyleSheet.absoluteFill}>
    <AnimatedPath animatedProps={path} transform="translate(.5 .5)" fill="none" stroke="#ffffff35" strokeWidth={1} />
  </Svg>;
}
