import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useNavigation,
  useRoute,
  useScrollToTop,
  useIsFocused,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { isLive, type Event, type EventFilters } from "../data/events";
import { useEvents, usePromotions, useLocalCatalog, useLocalPromotions, seedEvent } from "../data/queries";
import { useEventClock } from "../data/useEventClock";
import { useAuth } from "../auth/AuthProvider";
import { usePreferences } from "../usePreferences";
import { EventBrowseCard } from "../ui/EventBrowseCard";
import {
  Feedback,
  Loading,
  webListScrollProps,
} from "../ui/common";
import { Text } from "../ui/Text";
import { colors } from "../ui/theme";
import { EventsMapPanel } from '../map/EventsMapPanel';
import { mixFeedPromotions, nextPromotionExpiry, promotionIsCurrent } from '@packages/app-core/events/promotions';
import { VisiblePromotion, trackPromotion } from '../ui/VisiblePromotion';
import { useNavbarScroll } from '../navigation/useNavbarScroll';
import type { HomeShortcut, RootParamList, TabsParamList } from "../navigation/types";
import { canonicalHomeCity, homeSectionEvents } from '@packages/app-core/events/localHome';
import { getEventDateRange } from "@packages/app-core/events/dateFilters";
import { useDebouncedDiscoverySearch } from './useDebouncedDiscoverySearch';
import { mapFilterKey, activeDiscoveryStart, discoveryFilterCount, discoveryLocationQuery, eventMatchesSearch, eventWithinDistance, resetDiscoveryFilters } from '@packages/app-core/events/discoveryFilters';
import { DiscoveryToolbar } from './DiscoveryToolbar';
import { DiscoveryScenes } from './DiscoveryScenes';
import { DiscoveryKeyboardArea } from './DiscoveryKeyboardArea';
import { DiscoverySearchInteraction } from './DiscoverySearchInteraction';
import { DiscoveryFiltersSheet } from './DiscoveryFiltersSheet';
import { DiscoveryDateRibbon } from './DiscoveryDateRibbon';
import {
  defaultEventFilters,
  cityCenters,
} from "@packages/app-core/events/constants";
import Animated, { runOnJS, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated';
import { MorphVisibility } from './MorphVisibility';
import { dateRibbonControlsOpacity, type DateRibbonSource } from '@packages/app-core/events/dateRibbon';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
import { initialDiscoveryControlsState } from './discoveryControlsMotion';

const noMapEvents: Event[] = [];

/** Focus changes fetch eligibility without rebuilding the glass search header. */
function DiscoveryActivity({ query, view, shortcut }: { query: EventFilters; view: string; shortcut?: HomeShortcut }) {
  const focused = useIsFocused();
  const { ready, user } = useAuth('account');
  const manual = focused && !shortcut;
  const { query: events, loadMore } = useEvents(query, manual);
  usePromotions(manual && ready && view === 'list');
  useLocalCatalog(shortcut?.city ?? null, user?.id, focused && ready);
  useLocalPromotions(shortcut?.city ?? null, user?.id, focused && ready && view === 'list');
  useEffect(() => { if (manual && view === 'map') loadMore(); }, [manual, view, events.data, events.isFetching, events.hasNextPage]);
  return null;
}

export function DiscoveryScreen() {
  // Public event queries survive identity changes. This screen does not need
  // to rebuild its glass header when another account signs in or out.
  const { copy } = usePreferences('copy'),
    insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const route =
    useRoute<BottomTabScreenProps<TabsParamList, "Explore">["route"]>();
  const [manualFilters, setManualFilters] = useState(defaultEventFilters);
  const [shortcut, setShortcut] = useState<HomeShortcut>();
  const [shortcutFilters, setShortcutFilters] = useState<typeof defaultEventFilters>();
  const [visited, setVisited] = useState<number>();
  const [manualVisit, setManualVisit] = useState<number>();
  const filters = useMemo(() => shortcut ? shortcutFilters ?? {
    ...defaultEventFilters, city: shortcut.city, categories: shortcut.genre ? [shortcut.genre] : [],
    distance: shortcut.kind === 'nearby' ? 25 : 0,
  } : manualFilters, [shortcut, shortcutFilters, manualFilters]);
  const setFilters = useCallback((next: typeof defaultEventFilters) => {
    if (shortcut && next.city === shortcut.city && next.date === 'See all' && next.distance === (shortcut.kind === 'nearby' ? 25 : 0) &&
      (shortcut.kind !== 'genre' || (next.categories.length === 1 && next.categories[0] === shortcut.genre))) {
      setShortcutFilters(next);
      return;
    }
    setShortcut(undefined);
    setManualFilters(next);
  }, [shortcut]);
  const [panel, setPanel] = useState<'all' | 'city' | null>(null);
  const [view, setView] = useState<'list' | 'map'>('list');
  if (route.params?.home && route.params.home.visit !== visited) {
    setVisited(route.params.home.visit);
    setShortcut(route.params.home);
    setShortcutFilters(undefined);
    setView('list');
  }
  if (route.params?.manualVisit && route.params.manualVisit !== manualVisit) {
    setManualVisit(route.params.manualVisit);
    setShortcut(undefined);
  }
  const tabNavigation = useNavigation<BottomTabScreenProps<TabsParamList, 'Explore'>['navigation']>();
  useEffect(() => tabNavigation.addListener('tabPress', () => {
    if (!tabNavigation.isFocused()) setShortcut(undefined);
  }), [tabNavigation]);
  const viewportWidth = useWindowDimensions().width;
  const overlayToolbar = Platform.OS === 'ios' || view === 'map';
  const searchActivityRef = useRef<((active: boolean) => void) | null>(null);
  const [searching, setSearching] = useState(false), [dateExpanded, setDateExpanded] = useState(false);
  const dateProgress = useSharedValue(0);
  const calendarMotion = useSharedValue(initialDiscoveryControlsState(false).filter);
  const [dateSource, setDateSource] = useState<DateRibbonSource>({ x: 264, y: 0 });
  const reduceDateMotion = useReducedMotionPreference();
  const dateControlsOpacity = useDerivedValue(() => dateRibbonControlsOpacity(dateProgress.value, dateSource.x, reduceDateMotion));
  const [dateControlsVisible, setDateControlsVisible] = useState(true);
  useAnimatedReaction(() => dateControlsOpacity.value >= .5, (visible, previous) => {
    if (visible !== previous) runOnJS(setDateControlsVisible)(visible);
  });
  const toolbarDateOpacity = useAnimatedStyle(() => ({ opacity: dateControlsOpacity.value }));
  const toolbarInteractive = !dateExpanded && dateControlsVisible;
  const setSearchActive = useCallback((active: boolean) => { searchActivityRef.current?.(active); setSearching(active); }, []);
  const keyboardGestureEndRef = useRef<(() => void) | null>(null);
  const navbarScroll = useNavbarScroll(view === 'list');
  const wide=viewportWidth>=1024&&Platform.OS==='web';
  const [baseToolbarHeight,setToolbarHeight]=useState(44);
  const toolbarHeight = Math.max(54, baseToolbarHeight + 10);
  const [userLocation,setUserLocation]=useState<readonly[number,number]|null>(null);
  const updateLocation = useCallback((next: readonly [number, number]) => {
    setUserLocation(current => current?.[0] === next[0] && current[1] === next[1] ? current : next);
  }, []);
  const search=useDebouncedDiscoverySearch(filters.q);
  const openPanel = (kind: 'all' | 'city') => { Keyboard.dismiss(); setPanel(kind); };
  const list = useRef<FlatList<Event>>(null);
  const visibleList = useMemo(() => ({ get current() { return view === 'list' ? list.current : null; } }), [view]);
  useScrollToTop(visibleList);
  useEffect(() => {
    if (route.params?.date)
      setManualFilters((current) => ({ ...current, date: route.params!.date!,dateFrom:'',dateTo:'' }));
  }, [route.params]);
  const cityCenter = cityCenters[filters.city] ?? null;
  const center = filters.distance > 0 ? (shortcut?.coords ?? (filters.city ? cityCenter : userLocation)) : null;
  const query = useMemo<EventFilters>(() => {
    const range = getEventDateRange(filters.date,filters);
    return {
      category: filters.categories.join(","),
      vibe: filters.vibes.join(","),
      ...discoveryLocationQuery(filters.city, center, filters.distance),
      q: search,
      ...range,
      startsAfter: activeDiscoveryStart(range.startsAfter),
    };
  }, [filters.categories,filters.vibes,filters.city,filters.date,filters.dateFrom,filters.dateTo,filters.distance,center,search]);
  const { query: manualEvents, items: eventItems, loadMore } = useEvents(query, false);
  const { user } = useAuth('account');
  const localCatalog = useLocalCatalog(shortcut?.city ?? null, user?.id, false);
  const localPromotions = useLocalPromotions(shortcut?.city ?? null, user?.id, false);
  const events = shortcut ? localCatalog : manualEvents;
  const mapPagesPending = !shortcut && !!manualEvents.hasNextPage;
  const nextPageError = !shortcut && manualEvents.isFetchNextPageError;
  const retry = () => { void (nextPageError ? manualEvents.fetchNextPage() : events.refetch()); };
  const pagination = useRef({ view, loadMore });
  pagination.current = { view, loadMore };
  const loadVisibleList = useCallback(() => {
    if (!shortcut && pagination.current.view === 'list') pagination.current.loadMore();
  }, [shortcut]);
  const manualPromotions = usePromotions(false);
  const promotions = shortcut ? localPromotions : manualPromotions;
  const now = useEventClock(undefined, nextPromotionExpiry(promotions.data ?? [], Date.now()));
  const [promotionSeed] = useState(() => String(Date.now()));
  const feedPromotions = useMemo(() => (promotions.data ?? []).filter(p => p.placement === 'feed' && promotionIsCurrent(p, Math.max(now, Date.now()))), [promotions.data, now]);
  const campaigns = useMemo(() => new Map(feedPromotions.map(p => [p.event.id, p.campaignId])), [feedPromotions]);
  const mapEvents = useMemo(() => {
    if (!shortcut) return eventItems.filter(event => eventWithinDistance(event, center, filters.distance));
    const scoped = (localCatalog.data ?? []).filter(event => canonicalHomeCity(event.city) === shortcut.city &&
      eventMatchesSearch(event, filters.q ?? '') && (!filters.vibes.length || filters.vibes.includes(event.vibe)) &&
      (!filters.categories.length || filters.categories.includes(event.category)));
    if (shortcut.kind === 'genre') return scoped.filter(event => event.category === shortcut.genre && (!event.status || event.status === 'published') &&
      Date.parse(event.startTime) < Date.parse(event.endTime) && Date.parse(event.endTime) > now)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime) || a.id.localeCompare(b.id));
    return homeSectionEvents(scoped, shortcut.kind, center, now, !!user);
  }, [shortcut, localCatalog.data, eventItems, center, filters, now, user]);
  const mapScope=mapFilterKey(filters,search,shortcut);
  const catalogueScope=JSON.stringify([mapScope,center,user?.id]);
  const lastCompleteMap=useRef<{scope:string;events:Event[]} | null>(null);
  const cataloguePending=mapPagesPending || events.isPending;
  const visibleMapEvents=cataloguePending
    ? (lastCompleteMap.current?.scope===catalogueScope ? lastCompleteMap.current.events : noMapEvents)
    : mapEvents;
  useEffect(()=>{
    if (!cataloguePending && events.data) lastCompleteMap.current={scope:catalogueScope,events:mapEvents};
    else if(lastCompleteMap.current?.scope!==catalogueScope)lastCompleteMap.current=null;
  },[cataloguePending,catalogueScope,events.data,mapEvents]);
  const displayed = useMemo(() => {
    if (shortcut) {
      const ids = new Set(mapEvents.map(event => event.id));
      const mixed = mixFeedPromotions(mapEvents, feedPromotions, promotionSeed, event => ids.has(event.id), 3);
      return shortcut.kind === 'homeTonight'
        ? [...mixed.filter(event => isLive(event, now)), ...mixed.filter(event => !isLive(event, now))]
        : mixed;
    }
    return mixFeedPromotions(eventItems, feedPromotions, promotionSeed, event => eventMatchesSearch(event,search) && (!filters.categories.length || filters.categories.includes(event.category)) && (!filters.vibes.length || filters.vibes.includes(event.vibe)) && (!query.city || query.city === event.city) && (!query.startsAfter || Date.parse(event.endTime) > Date.parse(query.startsAfter)) && (!query.startsBefore || Date.parse(event.startTime) < Date.parse(query.startsBefore)), 3).filter(event=>eventWithinDistance(event,center,filters.distance));
  }, [shortcut, mapEvents, eventItems, feedPromotions, promotionSeed, search, filters.categories, filters.vibes, query.city, query.startsAfter, query.startsBefore, center, filters.distance, now]);
  const renderEvent = useCallback(({ item }: { item: Event }) => <VisiblePromotion campaignId={campaigns.get(item.id)} style={{ flex: 1, maxWidth: '48.5%' }}><EventBrowseCard fill promoted={campaigns.has(item.id)}
    event={item} onOpen={() => { seedEvent(item); trackPromotion(campaigns.get(item.id), 'click'); navigation.navigate('Event', { id: item.id }); }}
  /></VisiblePromotion>, [campaigns, navigation]);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query]);
  return (
    <DiscoveryKeyboardArea
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingTop: overlayToolbar ? 0 : Math.max(24, insets.top),
      }}
    >
      <DiscoveryActivity query={query} view={view} shortcut={shortcut} />
      <View
        pointerEvents="box-none"
        style={{
          paddingHorizontal: 20,
          paddingBottom: 10,
          zIndex: 10,
          ...(overlayToolbar ? { position: 'absolute', left: 0, right: 0, top: Math.max(24, insets.top) } as const : {}),
        }}
      >
        <View style={{ height: toolbarHeight }}>
          <MorphVisibility opacityStyle={toolbarDateOpacity} style={{height:baseToolbarHeight}} pointerEvents={toolbarInteractive ? 'auto' : 'none'} aria-hidden={!toolbarInteractive} accessibilityElementsHidden={!toolbarInteractive} importantForAccessibility={toolbarInteractive ? 'auto' : 'no-hide-descendants'}>
            <DiscoveryToolbar filters={filters} onChange={setFilters} view={view} onViewChange={setView} onFilters={()=>openPanel('all')} filterCount={discoveryFilterCount(filters, Boolean(center))} onCity={()=>openPanel('city')} onHeight={setToolbarHeight} onSearchActivityChange={setSearchActive} keyboardGestureEndRef={keyboardGestureEndRef}
              calendarMotion={calendarMotion}
              onCalendarLayout={event => {
                const {x, y, width, height} = event.nativeEvent.layout;
                setDateSource(current => current.x === x && current.y === y && current.width === width && current.height === height
                  ? current : {x, y, width, height});
              }}
              calendar={<View testID="discovery-calendar-anchor" pointerEvents="none" style={{width:44,height:44}}/>}/>
          </MorphVisibility>
          <DiscoveryDateRibbon filters={filters} onChange={setFilters} onOpenChange={setDateExpanded} expanded={dateExpanded} progress={dateProgress} source={dateSource} calendarMotion={calendarMotion} searching={searching && !wide} center={center}/>
        </View>
        {shortcut && <Pressable testID="discover-home-filters" accessibilityRole="button" onPress={() => openPanel('all')}
          style={{ marginTop: 4, paddingVertical: 6, alignSelf: 'flex-start', borderRadius: 16, paddingHorizontal: 10, backgroundColor: colors.bg }}>
          <Text style={{ color: colors.text, fontSize: 13 }}>{[shortcut.city, shortcut.genre ?? copy({
            live: 'common.liveNow', tonight: 'home.tonight', homeTonight: 'home.tonight', nearby: 'home.nearYou', upcoming: 'home.upcoming', genre: 'filters.music',
          }[shortcut.kind]), shortcut.kind === 'nearby' ? '25 km' : ''].filter(Boolean).join(' · ')}</Text>
        </Pressable>}
      </View>
      <DiscoveryScenes view={view}
        map={<EventsMapPanel filterKey={mapScope} events={visibleMapEvents} toolbarHeight={toolbarHeight + (shortcut ? 32 : 0)} onLocationChange={updateLocation} distance={filters.distance || 15} cityCenter={cityCenter ? { latitude: cityCenter[0], longitude: cityCenter[1] } : null} onOpen={event => { seedEvent(event); navigation.navigate('Event', { id: event.id }); }} loading={events.isPending || events.isFetching || (mapPagesPending && !nextPageError)} error={events.isError} retry={retry} />}
        list={<FlatList
        ref={list}
        {...navbarScroll}
        style={{ flex: 1 }}
        testID="events-list"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="never"
        alwaysBounceVertical
        data={displayed}
        numColumns={2}
        columnWrapperStyle={{ gap: 12 }}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          // The list scrolls beneath the glass. Only its initial content is
          // inset; a padded parent would clip every card below an opaque strip.
          paddingTop: Platform.OS === 'ios' ? Math.max(24, insets.top) + toolbarHeight + 10 + (shortcut ? 32 : 0) : 0,
          paddingHorizontal: 20,
          paddingBottom: 110,
          gap: 20,
        }}
        renderItem={renderEvent}
        ListEmptyComponent={
          events.isPending ? (
            <Loading />
          ) : events.isError ? (
            <Feedback
              title={copy("feedback.loadFailed")}
              busy={events.isFetching}
              retry={() => void events.refetch()}
            />
          ) : (
            <View style={s.empty}>
              <Text
                style={{ color: colors.text, fontSize: 14, fontWeight: "500" }}
              >
                {copy("events.noMatch")}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>
                {copy("events.tryAnother")}
              </Text>
              <Pressable
                onPress={() =>
                  setFilters(resetDiscoveryFilters(filters))
                }
              >
                <Text
                  style={{
                    color: colors.accent,
                    fontSize: 14,
                    fontWeight: "500",
                    marginTop: 12,
                  }}
                >
                  {copy("events.resetFilters")}
                </Text>
              </Pressable>
            </View>
          )
        }
        {...webListScrollProps(loadVisibleList)}
        onEndReached={loadVisibleList}
        onEndReachedThreshold={0.6}
        ListFooterComponent={
          !shortcut && manualEvents.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent} style={{ padding: 20 }} />
          ) : events.isError && displayed.length > 0 ? (
            <Feedback
              title={copy("feedback.loadFailed")}
              busy={events.isFetching}
              retry={retry}
            />
          ) : undefined
        }
      />}/>
      {Platform.OS !== 'web' && <DiscoverySearchInteraction activityRef={searchActivityRef}
        gestureEndRef={keyboardGestureEndRef} listRef={list} />}
      {panel && <DiscoveryFiltersSheet value={filters} onApply={setFilters} onDismiss={() => setPanel(null)}
        gpsReady={Boolean(userLocation)} showCities={panel === 'city'} />}
    </DiscoveryKeyboardArea>
  );
}
const s = StyleSheet.create({
  empty: {
    marginTop: 48,
    paddingHorizontal: 20,
    paddingVertical: 40,
    borderStyle: "dashed",
    borderWidth: 1,
    borderColor: "#ffffff26",
    alignItems: "center",
  },
});
