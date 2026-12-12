import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, PanResponder, Pressable, StyleSheet, View, useWindowDimensions, type ViewInstance } from 'react-native';
import {
  createCarouselCatalogue, carouselNeighborReveal, carouselRailWindow, clampCarousel, mapCardPresentation,
  MAP_CARD_GAP, MAP_CARD_MAX_VIEWPORT, MAP_CARD_PADDING, MAP_CARD_PEEK, MAP_CARD_SETTLE_LIMIT, MAP_PILL_HEIGHT,
} from '@packages/app-core/events/map/carouselGestures';
import { formatDate } from '../data/events';
import { usePreferences } from '../usePreferences';
import { GlassSurface, supportsLiquidGlass } from '../ui/GlassSurface';
import { TabBarSurfaceFallback } from '../navigation/TabBarSurfaceFallback';
import { createMapCarouselResponder, type MapCarouselDisplay, type MapCarouselMotionValue } from './mapCarouselResponder';
import { MAP_CAROUSEL_SHADOW_SPACE, MapCarouselDetails, MapCarouselPhoto, MapCarouselPillLabel, styles, type MapCarouselProps } from './mapCarouselVisuals';
import { mapTraceEnvironment, nextMapTraceInstance, traceFlatMapSurface, traceMapTransitions, writeMapTrace } from './mapTransitionTrace';

const curved = { borderCurve: 'continuous' } as const;
const AnimatedGlass = Animated.createAnimatedComponent(GlassSurface);
// Include both endpoints and the short opening overshoot. Geometry and alpha
// samples are taken from the same presentation function as the full renderer.
const inputRange = [...Array.from({ length: 51 }, (_, index) => index / 50), 1.004, 1.008, 1.016, 1.024, 1.04, 1.08];
const baseAnimation = { useNativeDriver: false, isInteraction: false } as const;

function useSystemMotion() {
  const [reduced, setReduced] = useState(false);
  const [solid, setSolid] = useState(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduced(value); }).catch(() => {});
    void AccessibilityInfo.isReduceTransparencyEnabled?.().then(value => { if (active) setSolid(value); }).catch(() => {});
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    const transparency = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setSolid);
    return () => { active = false; motion.remove(); transparency.remove(); };
  }, []);
  return { reduced, solid };
}

function createTrack(initial: number): MapCarouselMotionValue & {
  value: Animated.Value;
  listen(to?: (position: number) => void): () => void;
} {
  const value = new Animated.Value(initial);
  let visible = initial;
  return {
    value,
    read: () => visible,
    listen(to) {
      const id = value.addListener(({ value: next }) => { visible = next; to?.(next); });
      return () => value.removeListener(id);
    },
    stop: () => value.stopAnimation(),
    snap(next) { visible = next; value.setValue(next); },
    animate(destination, config, onComplete) {
      const animation = 'duration' in config
        ? Animated.timing(value, { ...baseAnimation, toValue: destination, ...config })
        : Animated.spring(value, { ...baseAnimation, toValue: destination, restDisplacementThreshold: .001, restSpeedThreshold: .04, ...config });
      animation.start(({ finished }) => { if (finished) onComplete?.(); });
    },
  };
}

export function MapEventsCarouselIOS(props: MapCarouselProps) {
  const { events: incoming, activeIndex: requested, width, bottom, insetLeft, insetRight, height, initiallyCollapsed, pinRevision } = props;
  const { copy, language } = usePreferences('copy');
  const { reduced, solid } = useSystemMotion();
  const { fontScale } = useWindowDimensions();
  const viewport = clampCarousel(Number.isFinite(width) ? width - insetLeft - insetRight : 1, 1, MAP_CARD_MAX_VIEWPORT);
  const cardWidth = Math.max(1, viewport - 2 * MAP_CARD_PADDING);
  const stride = cardWidth + MAP_CARD_GAP;
  const [labelWidth, setLabelWidth] = useState(148);
  const pillWidth = Math.min(cardWidth, labelWidth);
  const pillHeight = Math.max(MAP_PILL_HEIGHT, 22 + 20 * fontScale);
  const travel = Math.max(72, height - pillHeight);
  const [catalogue] = useState(() => createCarouselCatalogue<MapCarouselProps['events'][number]>());
  const [, refreshCatalogue] = useState(0);
  const motion = useRef<() => boolean>(() => false);
  const {events, activeIndex} = catalogue.read(incoming, requested, pinRevision, props.filterKey, motion.current);
  const count = copy('eventMap.resultCount', { count: props.generalCount ?? events.length });
  const ids = useMemo(() => events.map(event => event.id), [events]);
  const setup = { ids, activeIndex, pinRevision, stride, travel, reduced };
  const latest = useRef(props);
  latest.current = props;
  const [display, setDisplay] = useState<MapCarouselDisplay>(() => ({
    collapsed: initiallyCollapsed, focal: activeIndex, windowIndex: activeIndex, destination: activeIndex,
  }));
  const [morph] = useState(() => createTrack(Number(!initiallyCollapsed)));
  const [rail] = useState(() => createTrack(activeIndex));
  const [controller] = useState(() => createMapCarouselResponder(setup, initiallyCollapsed, morph, rail, {
    display: setDisplay,
    idle: () => { if (catalogue.pending) refreshCatalogue(v => v + 1); },
    collapse: value => latest.current.onCollapsed(value),
    closed: revision => latest.current.onClosed?.(revision),
    select: id => latest.current.onSelect(id, true),
  }));
  motion.current = controller.moving;
  const [traceInstance] = useState(nextMapTraceInstance);
  const accepted = useRef<{ axis: 'horizontal' | 'vertical'; dx: number; dy: number } | null>(null);
  const toggle = useRef<ViewInstance>(null);
  const focusPill = useRef(false);
  useLayoutEffect(() => {
    controller.activate();
    const stopMorph = morph.listen();
    const stopRail = rail.listen(controller.followRail);
    if (traceMapTransitions) writeMapTrace(traceInstance, 'mount', { ...mapTraceEnvironment(), gestureDelivery: 'rn-responder' });
    return () => { controller.dispose(); stopRail(); stopMorph(); };
  }, [controller, morph, rail, traceInstance]);
  useLayoutEffect(() => {
    controller.sync({ ids, activeIndex, pinRevision, stride, travel, reduced });
  }, [controller, ids, activeIndex, pinRevision, stride, travel, reduced]);
  useEffect(() => {
    if (display.collapsed && focusPill.current && toggle.current) {
      focusPill.current = false;
      AccessibilityInfo.sendAccessibilityEvent(toggle.current, 'focus');
    }
  }, [display.collapsed]);
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, event) => {
      const axis = controller.claim(event.dx, event.dy, event.numberActiveTouches);
      if (!axis) return false;
      accepted.current = { axis, dx: event.dx, dy: event.dy };
      return true;
    },
    onPanResponderGrant: () => {
      const start = accepted.current;
      if (!start) return;
      // PanResponder zeroes dx/dy on grant. Keep the movement that activated it.
      controller.begin(start.axis);
      controller.drag(start.dx, start.dy);
    },
    onPanResponderMove: (_, event) => {
      const start = accepted.current;
      if (!start) return;
      if (event.numberActiveTouches > 1) {
        accepted.current = null;
        controller.finish(0, 0, true);
      } else controller.drag(start.dx + event.dx, start.dy + event.dy);
    },
    onPanResponderRelease: (_, event) => {
      accepted.current = null;
      // PanResponder reports points/ms. The shared physics expect points/sec.
      controller.finish(event.vx * 1000, event.vy * 1000, false);
    },
    onPanResponderTerminate: () => {
      accepted.current = null;
      controller.finish(0, 0, true);
    },
  }), [controller]);
  const geometry = useMemo(() => {
    const samples = inputRange.map(progress => mapCardPresentation(progress, cardWidth, height, pillWidth, pillHeight, reduced));
    const blend = (get: (sample: ReturnType<typeof mapCardPresentation>) => number) => morph.value.interpolate({
      inputRange, outputRange: samples.map(get), extrapolate: 'clamp',
    });
    const reveal = morph.value.interpolate({ inputRange: [0, .46, 1], outputRange: [0, carouselNeighborReveal(.46), 1], extrapolate: 'clamp' });
    return {
      bounds: { width: blend(p => p.width), height: blend(p => p.height), borderRadius: blend(p => p.radius) },
      neighbor: { width: blend(p => cardWidth * p.scale), height: blend(p => height * p.scale), borderRadius: blend(p => 21 * p.scale) },
      left: blend(p => (viewport - p.width) / 2),
      coverScale: blend(p => p.coverScale), neighborScale: blend(p => p.scale), settleScale: blend(p => p.settleScale),
      artOpacity: blend(p => p.artworkOpacity), detailsOpacity: blend(p => p.detailsWithinArtwork),
      shadowOpacity: blend(p => p.shadowOpacity),
      pillOpacity: blend(p => p.pillOpacity), reveal,
    };
  }, [cardWidth, height, morph, pillHeight, pillWidth, reduced, viewport]);
  const frame = {
    ...geometry.bounds, left: geometry.left,
    transform: [{ translateX: Animated.multiply(Animated.subtract(display.focal, rail.value), stride) }, { scale: geometry.settleScale }],
  };
  const indices = carouselRailWindow(events.length, display.windowIndex, display.destination);
  const flat = solid || traceFlatMapSurface;
  return <View {...responder.panHandlers} collapsable={false} pointerEvents="box-none" testID="map-events-tray"
    style={[styles.tray, { width: viewport, left: insetLeft + (width - insetLeft - insetRight - viewport) / 2, bottom: bottom - MAP_CAROUSEL_SHADOW_SPACE, height: height + Math.ceil(height * MAP_CARD_SETTLE_LIMIT) + 2 * MAP_CAROUSEL_SHADOW_SPACE }]}>
    <View pointerEvents="box-none" testID="map-events-stage" style={styles.stage}>
    <Animated.View pointerEvents="none" style={[styles.materialFrame, curved, frame]}>
      <Animated.View testID="map-carousel-shadow" pointerEvents="none"
        style={[styles.shadow, curved, { borderRadius: geometry.bounds.borderRadius, opacity: geometry.shadowOpacity }]} />
      {supportsLiquidGlass && !flat ? <AnimatedGlass testID="map-carousel-material" interactive={false}
        style={[StyleSheet.absoluteFill, curved, { borderRadius: geometry.bounds.borderRadius }]} />
        : <Animated.View testID="map-carousel-material"
          style={[styles.material, curved, { borderRadius: geometry.bounds.borderRadius, borderColor: '#ffffff24' }, flat && styles.solidMaterial]}>
          {!flat && <TabBarSurfaceFallback style={StyleSheet.absoluteFill} />}
        </Animated.View>}
    </Animated.View>
    <View pointerEvents={display.collapsed ? 'none' : 'box-none'} testID="map-events-carousel" style={StyleSheet.absoluteFill}
      accessibilityElementsHidden={display.collapsed} importantForAccessibility={display.collapsed ? 'no-hide-descendants' : 'auto'}>
      {indices.map(index => {
        const event = events[index];
        if (!event) return null;
        const side = Math.sign(index - display.focal);
        // Only the focal card changes aspect. Neighbors are uniformly scaled:
        // keep their photo/mask layout fixed instead of resizing it every frame.
        const bounds = side === 0 ? geometry.bounds : { width: cardWidth, height, borderRadius: 21 };
        const date = formatDate(event.startTime, language, true, { timeSeparator: ' · ' });
        const location = event.locationName || event.city;
        const accessible = index === activeIndex && !display.collapsed;
        const slide = Animated.multiply(Animated.subtract(index, rail.value), stride);
        const translateX = side === 0 ? slide : Animated.add(slide, Animated.multiply(Animated.subtract(1, geometry.reveal), side * (MAP_CARD_PEEK + 6)));
        return <Animated.View key={event.id} pointerEvents="box-none" style={[
          styles.slot, { width: cardWidth, height, left: MAP_CARD_PADDING, opacity: side === 0 ? 1 : geometry.reveal, transform: [{ translateX }] },
        ]}>
          {side !== 0 && <Animated.View testID={`map-card-shadow-${event.id}`} pointerEvents="none"
            style={[styles.shell, styles.castShadow, curved, geometry.neighbor, { opacity: geometry.shadowOpacity }]} />}
          <Animated.View pointerEvents="box-none" style={[styles.shell, curved, bounds,
            { transform: [{ scale: side === 0 ? geometry.settleScale : geometry.neighborScale }] }]}>
            <Animated.View pointerEvents="box-none" style={[styles.mask, curved, { borderRadius: bounds.borderRadius }]}>
              <Animated.View pointerEvents="none" accessibilityElementsHidden testID={`map-card-content-${event.id}`}
                style={[styles.content, { width: cardWidth, height, opacity: geometry.artOpacity },
                  side === 0 && { transform: [{ scale: geometry.coverScale }] }]}>
                <MapCarouselPhoto uri={event.bannerUrl} avoidWorklets reduced={reduced} />
                <Animated.View testID={`map-card-copy-${event.id}`} style={[styles.copy, { opacity: geometry.detailsOpacity }]}>
                  <MapCarouselDetails event={event} title={event.title} date={date} location={location} />
                </Animated.View>
              </Animated.View>
              <Pressable testID={`map-event-card-${event.id}`} accessibilityRole="button" accessible={accessible}
                accessibilityLabel={`${copy('events.viewEvent')}: ${event.title}. ${date}. ${location || ''}`}
                accessibilityActions={[
                  ...(activeIndex > 0 ? [{ name: 'previousEvent', label: copy('discovery.previous') }] : []),
                  ...(activeIndex < events.length - 1 ? [{ name: 'nextEvent', label: copy('discovery.next') }] : []),
                  { name: 'hideEvents', label: copy('eventMap.hideEvents') },
                ]}
                onAccessibilityAction={e => {
                  if (e.nativeEvent.actionName === 'nextEvent') controller.step(1);
                  if (e.nativeEvent.actionName === 'previousEvent') controller.step(-1);
                  if (e.nativeEvent.actionName === 'hideEvents') { focusPill.current = true; controller.hide(); }
                }}
                onPress={() => { if (controller.tapCard(event.id)) props.onOpen(event); }} style={styles.cardAction} />
              <Animated.View pointerEvents="none" style={[styles.rim, curved, { borderRadius: bounds.borderRadius, opacity: geometry.artOpacity }]} />
            </Animated.View>
          </Animated.View>
        </Animated.View>;
      })}
    </View>
    <Animated.View pointerEvents={display.collapsed ? 'box-none' : 'none'} style={[styles.toggle, frame]}>
      <Pressable ref={toggle} testID="map-carousel-toggle" accessibilityRole="button" disabled={!display.collapsed}
        accessible={display.collapsed} accessibilityState={{ expanded: !display.collapsed }}
        accessibilityLabel={`${copy('eventMap.showEvents')}. ${count}`} onPress={controller.show}
        style={({ pressed }) => [styles.togglePress, pressed && styles.togglePressed]}>
        <Animated.View pointerEvents="none" accessibilityElementsHidden
          style={[styles.pillCopy, { width: pillWidth, height: pillHeight, opacity: geometry.pillOpacity }]}>
          <MapCarouselPillLabel label={count} />
        </Animated.View>
      </Pressable>
    </Animated.View>
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={e => { const measured = Math.ceil(e.nativeEvent.layout.width); if (measured > 0) setLabelWidth(measured); }} style={styles.measure}>
      <MapCarouselPillLabel label={count} />
    </View>
    </View>
  </View>;
}
