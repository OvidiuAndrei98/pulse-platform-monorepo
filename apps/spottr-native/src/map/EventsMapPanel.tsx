import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Location from 'expo-location';
import { Clock, LocateFixed, Minus, Plus, X } from 'lucide-react-native';
import { EventMap } from './EventMap';
import { DEFAULT_CENTER, validCoordinate, zoomForDistance, type Coordinate, type Point } from '@packages/app-core/maps/geometry';
import { useEventClock } from '../data/useEventClock';
import { nextLiveBoundary } from '@packages/app-core/events/live';
import { isLive, type Event } from '../data/events';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { EventImage, Feedback } from '../ui/common';
import { usePreferences } from '../usePreferences';
import { formatEventTime } from '@packages/app-core/events/dateFormat';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MapEventsCarousel } from './MapEventsDeck';
import { mapCarouselHeight } from './mapCarouselVisuals';
import { carouselIndex, MAP_PILL_HEIGHT } from '@packages/app-core/events/map/carouselGestures';
import { iosTabBarBottom, tabBarBottom, tabBarHeight } from '../navigation/tabCapsuleGeometry';
import { GlassButtonGroup } from '../ui/GlassButtonGroup';
import { GlassPressable } from '../ui/GlassPressable';
import { GlassSurface } from '../ui/GlassSurface';

import { mapCatalogue, localMapEvents, sameMapMembers, selectMapGroup, type LocalMapSelection } from '@packages/app-core/maps/discoveryMarkers';

type MapSelection = { id: string | null; source: 'rail' | 'pin' | 'catalog'; revision: number; pinRevision: number };

export function EventsMapPanel({ events, cityCenter, distance, filterKey, onOpen, loading, error, retry,toolbarHeight=44,onLocationChange }: { events: Event[]; filterKey:string; cityCenter?: Coordinate | null; distance: number; onOpen: (event: Event) => void; loading: boolean; error: boolean; retry: () => void;toolbarHeight?:number;onLocationChange?:(coordinate:readonly[number,number])=>void }) {
  const { copy, language } = usePreferences(), [location, setLocation] = useState<Coordinate | null>(null);
  const [camera, setCamera] = useState({ center: cityCenter ?? DEFAULT_CENTER, zoom: 12 });
  const [selection, setSelection] = useState<MapSelection>({ id: null, source: 'catalog', revision: 0, pinRevision: 0 });
  const selected = selection.id;
  const [point, setPoint] = useState<Point | null>(null), [previewHeight, setPreviewHeight] = useState(150);
  const [locating, setLocating] = useState(false), [locationError, setLocationError] = useState('');
  const [mapFailed, setMapFailed] = useState(false), [mapAttempt, setMapAttempt] = useState(0);
  const viewport = useRef(camera), generation = useRef(0), pending = useRef(false), cameraIntent = useRef(0);
  const dimensions = useWindowDimensions(), [width, setWidth] = useState(dimensions.width);
  const [collapsed,setCollapsed]=useState(false);
  const mapEvents=useMemo(()=>mapCatalogue(events),[events]);
  const [local,setLocal]=useState<LocalMapSelection|null>(null);
  const [closed,setClosed]=useState(false),[desktopDeck,setDesktopDeck]=useState(false);
  const deck=useMemo(()=>localMapEvents(mapEvents,local,filterKey),[mapEvents,local,filterKey]);
  useLayoutEffect(()=>{if(local && deck===mapEvents)setLocal(null);},[deck,mapEvents,local]);
  const now=useEventClock(undefined,nextLiveBoundary(mapEvents,Date.now()));
  const carousel = Platform.OS !== 'web' || dimensions.width < 768 || desktopDeck;
  const previousIndex = useRef(0);
  const activeIndex = carouselIndex(deck, selected, previousIndex.current);
  const activeId = deck[activeIndex]?.id ?? null;
  const focus = selection.source === 'rail' && selected && selected === activeId
    ? { id: selected, revision: selection.revision, visibleOnly:deck!==mapEvents } : null;
  const inset = useSafeAreaInsets(), controlTop = Math.max(24, inset.top)+toolbarHeight+12;
  const bottom = (Platform.OS === 'ios' ? iosTabBarBottom(inset.bottom) : tabBarBottom) + tabBarHeight + 12;
  const railHeight = mapCarouselHeight(dimensions.fontScale);
  const obstacles=useMemo(()=>[
    {left:0,top:0,right:width,bottom:controlTop-8},
    {left:width-60,right:width-16,top:controlTop,bottom:controlTop+144},
  ],[width,controlTop]);
  const layoutBottom=carousel ? bottom+(mapEvents.length?(collapsed?Math.max(MAP_PILL_HEIGHT,22+20*dimensions.fontScale):railHeight):0)+8 : 0;
  const choose = (id: string, focusMap = false) => {
    if (!deck.some(event => event.id === id)) return;
    if (focusMap) cameraIntent.current++;
    setSelection(current => current.id === id ? current
      : { ...current, id, source: focusMap ? 'rail' : 'catalog', revision: current.revision + 1 });
  };
  const selectPin = (id: string | null) => {
    setClosed(false);
    cameraIntent.current++;
    setSelection(current => ({ id, source: 'pin', revision: current.revision + 1,
      pinRevision: current.pinRevision + Number(Boolean(id)) }));
    setPoint(null);
  };
  useLayoutEffect(() => {
    if (carousel && activeId && !closed) {
      previousIndex.current = activeIndex;
      if (activeId !== selected) setSelection(current => current.id === selected ? { ...current, id: activeId, source: 'catalog' } : current);
    } else if (!loading && selected && !mapEvents.some(event => event.id === selected)) {
      setSelection(current => current.id === selected ? { ...current, id: null, source: 'catalog' } : current);
    }
  }, [activeId, activeIndex, carousel, mapEvents, selected, closed, loading]);
  useEffect(() => () => { generation.current++; pending.current = false; }, []);
  useEffect(() => { setCamera({ center: cityCenter ?? location ?? DEFAULT_CENTER, zoom: zoomForDistance(distance) }); }, [cityCenter?.latitude, cityCenter?.longitude, distance]);
  const locate = async () => {
    if (pending.current) return;
    pending.current = true; setLocating(true); setLocationError('');
    const version = generation.current, intent = ++cameraIntent.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        (async () => {
          const permission = await Location.requestForegroundPermissionsAsync();
          if (!permission.granted) throw new Error('feedback.locationDenied');
          return await Location.getLastKnownPositionAsync({ maxAge: 60_000 }) ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        })(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('feedback.locationTimeout')), 15_000); }),
      ]);
      if (!validCoordinate(result.coords)) throw new Error('feedback.locationUnavailable');
      if (version === generation.current) {
        setLocation(result.coords);
        onLocationChange?.([result.coords.latitude,result.coords.longitude]);
        if (intent === cameraIntent.current) {
          setSelection(current => current.source === 'rail' ? { ...current, source: 'catalog' } : current);
          setCamera({ center: result.coords, zoom: viewport.current.zoom });
        }
      }
    } catch (cause) {
      if (version === generation.current) setLocationError(cause instanceof Error && ['feedback.locationDenied', 'feedback.locationTimeout'].includes(cause.message) ? cause.message : 'feedback.locationUnavailable');
    } finally {
      clearTimeout(timer);
      if (version === generation.current) { pending.current = false; setLocating(false); }
    }
  };
  useEffect(() => { void locate(); }, []);
  const changeZoom = (delta: number) => {
    cameraIntent.current++;
    setSelection(current => current.source === 'rail' ? { ...current, source: 'catalog' } : current);
    setCamera({ center: viewport.current.center, zoom: Math.max(3, Math.min(20, viewport.current.zoom + delta)) });
  };
  const event = events.find(row => row.id === selected), previewWidth = Math.min(width - 32, width >= 768 ? 320 : 304);
  return <View testID="events-map-panel" onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ flex: 1, overflow: 'hidden', backgroundColor: '#030604' }}>
    <EventMap key={mapAttempt} onErrorChange={setMapFailed} events={mapEvents} scope={filterKey} slotContext={cityCenter ? JSON.stringify(cityCenter) : 'nearby'} now={now} center={camera.center} zoom={camera.zoom} location={location} selected={closed ? null : carousel ? activeId : selected}
      onGroup={(ids, frontId) => {
        const group=selectMapGroup(mapEvents,ids,filterKey,Date.now());
        if (!group || (frontId !== undefined && !group.ids.includes(frontId))) return;
        const same = local?.filter === filterKey && sameMapMembers(deck, group.ids);
        if (same && !collapsed && (!frontId || frontId===activeId)) return;
        if(Platform.OS==='web'&&dimensions.width>=768&&!desktopDeck){setCollapsed(false);setDesktopDeck(true);}
        setLocal(same?local:group);selectPin(frontId ?? (same ? activeId : group.ids[0]!));
      }}
      onSelect={id => {
        if (carousel && !id) return;
        if (id && !mapEvents.some(event => event.id === id)) return;
        if(id && !carousel){setCollapsed(false);setDesktopDeck(true);}
        const venue = id && mapEvents.find(event => event.id === id)?.venueId;
        setLocal(id && venue ? selectMapGroup(mapEvents,[id],filterKey,Date.now()) : null);
        selectPin(id);
      }}
      onViewport={(center, zoom) => { viewport.current = { center, zoom }; }}
      onSelectedPoint={carousel ? () => {} : setPoint}
      attributionBottom={carousel?bottom+(mapEvents.length?railHeight:0)+8:0} layoutBottom={layoutBottom} obstacles={obstacles} focus={focus} />
    <GlassButtonGroup testID="map-controls" style={{ position: 'absolute', right: 16, top: controlTop, flexDirection: 'column' }}>
      <GlassSurface testID="map-zoom-capsule" style={s.zoomCapsule}>
        <Pressable testID="map-zoom-in" accessibilityRole="button" accessibilityLabel={copy('mapControls.zoomIn')}
          onPress={() => changeZoom(1)} style={s.zoomControl}><Plus size={18} color="white" /></Pressable>
        <View pointerEvents="none" style={s.zoomDivider} />
        <Pressable testID="map-zoom-out" accessibilityRole="button" accessibilityLabel={copy('mapControls.zoomOut')}
          onPress={() => changeZoom(-1)} style={s.zoomControl}><Minus size={18} color="white" /></Pressable>
      </GlassSurface>
      <GlassPressable fallback={Pressable} testID="map-locate" accessibilityRole="button" accessibilityLabel={copy('mapControls.findMyLocation')}
        accessibilityState={{ busy: locating }} onPress={() => void locate()} style={s.control}>
        <LocateFixed size={18} color="white" />
      </GlassPressable>
    </GlassButtonGroup>
    {(loading || locating) && !(mapFailed || error || locationError) && <ActivityIndicator color={colors.accent} style={{ position: 'absolute', top: controlTop + 56, left: 20 }} />}
    {Boolean(mapFailed || error || locationError) && <View testID="map-status-notice" pointerEvents="box-none" style={[s.notice, { top: controlTop }]}>
      <Feedback compact title={copy(mapFailed ? 'eventMap.loadFailed' : error ? 'eventMap.eventsUnavailable' : locationError)}
        busy={!mapFailed && (error ? loading : locating)}
        retry={mapFailed ? () => { setMapFailed(false); setPoint(null); setCamera({ ...viewport.current }); setMapAttempt(value => value + 1); } : error ? retry : () => void locate()} />
    </View>}
    {!carousel && event && point && <View testID="map-event-preview" onLayout={e => setPreviewHeight(e.nativeEvent.layout.height)} style={[s.preview, { width: previewWidth, left: point.x - previewWidth / 2, top: point.y - previewHeight - 45 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={() => selectPin(null)} style={s.close}><X size={14} color="#d4d4d8" /></Pressable>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <EventImage uri={event.bannerUrl} style={{ width: 56, height: 56, borderRadius: 8, borderWidth: 1, borderColor: '#ffffff1a' }} />
        <View style={{ flex: 1, paddingRight: 20 }}>
          <Text numberOfLines={1} style={{ color: 'white', fontWeight: '700', fontSize: 14 }}>{event.title}</Text>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', marginTop: 4 }}><Clock size={14} color="#a1a1aa" /><Text style={{ color: '#a1a1aa', fontSize: 12 }}>{formatEventTime(event.startTime, language)}</Text></View>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
            <Text style={s.badge}>{event.category || copy('events.generalCategory')}</Text>
            {isLive(event,now) && <Text style={[s.badge, { color: '#f87171', backgroundColor: '#00000099', borderColor: '#ef44444d' }]}>● {copy('common.liveNow').toUpperCase()}</Text>}
          </View>
        </View>
      </View>
      <Pressable accessibilityRole="button" testID="map-open-event" onPress={() => onOpen(event)} style={s.open}><Text style={{ color: 'white', fontSize: 12, fontWeight: '600' }}>{copy('events.viewEvent')}</Text></Pressable>
      <View pointerEvents="none" style={s.tip}/>
    </View>}
    {carousel && mapEvents.length > 0 && <MapEventsCarousel filterKey={filterKey} events={deck} generalCount={mapEvents.length} activeIndex={activeIndex} width={width} bottom={bottom}
      insetLeft={inset.left} insetRight={inset.right} height={railHeight} initiallyCollapsed={collapsed} pinRevision={selection.pinRevision}
      onCollapsed={value=>{setCollapsed(value);if(!value)setClosed(false);}}
      onClosed={revision=>{
        if(revision!==selection.pinRevision)return;
        if(local)previousIndex.current=0;
        setClosed(true);setLocal(null);setSelection(current=>({...current,id:null,source:'catalog'}));
      }} onSelect={choose} onOpen={event=>{const current=deck.find(row=>row.id===event.id);if(current)onOpen(current);}} />}
    {!mapEvents.length && !loading && !error && !mapFailed && <View pointerEvents="none" style={[s.empty, { bottom }]}>
      <Text style={s.emptyLabel}>{copy('common.noEvents')}</Text>
    </View>}
  </View>;
}
const s = StyleSheet.create({
  notice: { position: 'absolute', left: 16, right: 76, maxWidth: 420 },
  empty: { position: 'absolute', left: 20, right: 20, alignItems: 'center' },
  emptyLabel: { color: '#e4e4e7', backgroundColor: '#17171a', paddingVertical: 10, paddingHorizontal: 15, borderRadius: 16, fontSize: 13, textAlign: 'center' },
  control: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#121418ed', borderWidth: 1, borderColor: '#ffffff26', alignItems: 'center', justifyContent: 'center' },
  zoomCapsule: { width: 44, height: 88, borderRadius: 22, backgroundColor: '#121418ed', borderWidth: 1, borderColor: '#ffffff26', alignItems: 'center', justifyContent: 'center' },
  zoomControl: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  zoomDivider: { position: 'absolute', top: '50%', left: 10, right: 10, height: StyleSheet.hairlineWidth, backgroundColor: '#ffffff1a' },
  preview: { position: 'absolute', padding: 12, borderRadius: 12, backgroundColor: '#121418f2', borderWidth: 1, borderColor: '#ffffff1a', boxShadow: '0 8px 32px rgba(0,0,0,.5)' },
  close: { position: 'absolute', top: 12, right: 12, zIndex: 2, width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: '#ffffff1a', backgroundColor: '#ffffff26', alignItems: 'center', justifyContent: 'center' },
  badge: { color: '#e4e4e7', fontSize: 10, fontWeight: '600', paddingHorizontal: 10, paddingVertical: 5, height: 24, borderRadius: 12, borderWidth: 1, borderColor: '#ffffff1a', backgroundColor: '#ffffff26' },
  open: { marginTop: 12, height: 36, backgroundColor: '#ffffff26', borderWidth: 1, borderColor: '#ffffff1a', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  tip: { position: 'absolute', bottom: -6, left: '50%', marginLeft: -6, width: 12, height: 12, backgroundColor: '#121418f2', transform: [{ rotate: '45deg' }] },
});
