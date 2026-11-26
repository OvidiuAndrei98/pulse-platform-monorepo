import { AccentPressable } from '../ui/AccentPressable';
import { GlassPressable } from '../ui/GlassPressable';
import { ActionIcon } from '../ui/ActionIcon';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { CalendarDays, Check, ChevronDown, SlidersHorizontal } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  useNavigation,
  useRoute,
  useScrollToTop,
  useIsFocused,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { categories, type Event, type EventFilters } from "../data/events";
import { useEvents, usePromotions, seedEvent } from "../data/queries";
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
import type { RootParamList, TabsParamList } from "../navigation/types";
import { getEventDateRange } from "@packages/app-core/events/dateFilters";
import { useDebouncedDiscoverySearch } from './useDebouncedDiscoverySearch';
import { activeDiscoveryStart, eventMatchesSearch, eventWithinDistance } from '@packages/app-core/events/discoveryFilters';
import { DiscoveryToolbar } from './DiscoveryToolbar';
import { DiscoveryScenes } from './DiscoveryScenes';
import { DiscoveryKeyboardArea } from './DiscoveryKeyboardArea';
import { DiscoverySearchInteraction } from './DiscoverySearchInteraction';
import { DiscoveryCalendar } from './DiscoveryCalendar';
import { DiscoveryDateRibbon } from './DiscoveryDateRibbon';
import { DashboardDropdown } from '../dashboard/DashboardDropdown';
import {
  defaultEventFilters,
  cityCenters,
  eventCities,
  eventDateFilters,
  eventVibes,
} from "@packages/app-core/events/constants";
import {ActionButton as UIActionButton} from '../ui/ActionButton';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { MorphVisibility } from './MorphVisibility';
import { initialSearchBounds, searchMorphGeometry } from './searchMorph';
import { initialDiscoveryControlsState } from './discoveryControlsMotion';

const dateKeys = [
  "filters.seeAll",
  "filters.tonight",
  "filters.tomorrow",
  "filters.weekend",
  "filters.nextWeek",
];
/** Focus changes fetch eligibility without rebuilding the glass search header. */
function DiscoveryActivity({ query, view }: { query: EventFilters; view: string }) {
  const focused = useIsFocused();
  const { ready } = useAuth('account');
  const { query: events, loadMore } = useEvents(query, focused);
  usePromotions(focused && ready && view === 'list');
  useEffect(() => { if (focused && view === 'map') loadMore(); }, [focused, view, events.data, events.isFetching, events.hasNextPage]);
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
  const [filters, setFilters] = useState(defaultEventFilters),
    [draft, setDraft] = useState(defaultEventFilters),
    [open, setOpen] = useState(false);
  const [view, setView] = useState<'list' | 'map'>('list');
  const viewportWidth = useWindowDimensions().width;
  const dateControlBounds = useMemo(() => initialSearchBounds(viewportWidth - 40), [viewportWidth]);
  const overlayToolbar = Platform.OS === 'ios' || view === 'map';
  const searchActivityRef = useRef<((active: boolean) => void) | null>(null);
  const [searching, setSearching] = useState(false), [dateExpanded, setDateExpanded] = useState(false);
  const dateProgress = useSharedValue(0);
  const calendarMotion = useSharedValue(initialDiscoveryControlsState(false).filter);
  const [dateSource, setDateSource] = useState({ x: 264, y: 0 });
  const toolbarDateOpacity = useAnimatedStyle(() => ({ opacity: searchMorphGeometry(dateControlBounds, dateProgress.value).controls }));
  const toolbarDateMotion = useAnimatedStyle(() => {
    const shape = searchMorphGeometry(dateControlBounds, dateProgress.value, 144,
      { opening: dateExpanded, interactive: false, reduced: false, ios: Platform.OS === 'ios' });
    return { transform: [{ translateY: shape.controlsTranslateY }, { scale: shape.controlsScale }] };
  });
  const setSearchActive = useCallback((active: boolean) => { searchActivityRef.current?.(active); setSearching(active); }, []);
  const keyboardGestureEndRef = useRef<(() => void) | null>(null);
  const [calendarOpen,setCalendarOpen]=useState(false),calendarId=useId();
  const navbarScroll = useNavbarScroll(view === 'list');
  const wide=viewportWidth>=1024&&Platform.OS==='web';
  const [panel,setPanel]=useState<'all'|'more'|'date'|'city'>('all'),[filterError,setFilterError]=useState(''),[baseToolbarHeight,setToolbarHeight]=useState(44);
  const toolbarHeight = Math.max(54, baseToolbarHeight + 10);
  const [userLocation,setUserLocation]=useState<readonly[number,number]|null>(null);
  const search=useDebouncedDiscoverySearch(filters.q);
  const openPanel=(kind:typeof panel)=>{Keyboard.dismiss();setDraft(filters);setPanel(kind);setCalendarOpen(kind==='date');setFilterError('');setOpen(true);};
  const list = useRef<FlatList<Event>>(null);
  const visibleList = useMemo(() => ({ get current() { return view === 'list' ? list.current : null; } }), [view]);
  useScrollToTop(visibleList);
  useEffect(() => {
    if (route.params?.date)
      setFilters((current) => ({ ...current, date: route.params!.date!,dateFrom:'',dateTo:'' }));
  }, [route.params]);
  const query = useMemo<EventFilters>(() => {
    const range = getEventDateRange(filters.date,filters);
    return {
      category: filters.categories.join(","),
      vibe: filters.vibes.join(","),
      city: filters.city,
      q: search,
      ...range,
      startsAfter: activeDiscoveryStart(range.startsAfter),
    };
  }, [filters.categories,filters.vibes,filters.city,filters.date,filters.dateFrom,filters.dateTo,search]);
  const { query: events, items: eventItems, loadMore } = useEvents(query, false);
  const pagination = useRef({ view, loadMore });
  pagination.current = { view, loadMore };
  const loadVisibleList = useCallback(() => {
    if (pagination.current.view === 'list') pagination.current.loadMore();
  }, []);
  const promotions = usePromotions(false);
  const now = useEventClock(undefined, nextPromotionExpiry(promotions.data ?? [], Date.now()));
  const [promotionSeed] = useState(() => String(Date.now()));
  const feedPromotions = useMemo(() => (promotions.data ?? []).filter(p => p.placement === 'feed' && promotionIsCurrent(p, Math.max(now, Date.now()))), [promotions.data, now]);
  const campaigns = useMemo(() => new Map(feedPromotions.map(p => [p.event.id, p.campaignId])), [feedPromotions]);
  const center=cityCenters[filters.city]??userLocation;
  const displayed = useMemo(() => mixFeedPromotions(eventItems, feedPromotions, promotionSeed, event => eventMatchesSearch(event,search) && (!filters.categories.length || filters.categories.includes(event.category)) && (!filters.vibes.length || filters.vibes.includes(event.vibe)) && (!filters.city || filters.city === event.city) && (!query.startsAfter || Date.parse(event.endTime) > Date.parse(query.startsAfter)) && (!query.startsBefore || Date.parse(event.startTime) < Date.parse(query.startsBefore)), 3).filter(event=>eventWithinDistance(event,center,filters.distance)), [eventItems, feedPromotions, promotionSeed, search, filters.categories, filters.vibes, filters.city, query.startsAfter, query.startsBefore, center, filters.distance]);
  const mapEvents = useMemo(() => eventItems.filter(event=>eventWithinDistance(event,center,filters.distance)), [eventItems, center, filters.distance]);
  const renderEvent = useCallback(({ item }: { item: Event }) => <VisiblePromotion campaignId={campaigns.get(item.id)} style={{ flex: 1, maxWidth: '48.5%' }}><EventBrowseCard fill promoted={campaigns.has(item.id)}
    event={item} onOpen={() => { seedEvent(item); trackPromotion(campaigns.get(item.id), 'click'); navigation.navigate('Event', { id: item.id }); }}
  /></VisiblePromotion>, [campaigns, navigation]);
  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [query]);
  const choose = (key: "categories" | "vibes", value: string) =>
    setDraft((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((v) => v !== value)
        : [...current[key], value],
    }));
  return (
    <DiscoveryKeyboardArea
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingTop: overlayToolbar ? 0 : Math.max(24, insets.top),
      }}
    >
      <DiscoveryActivity query={query} view={view} />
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
          <MorphVisibility opacityStyle={toolbarDateOpacity} style={{height:baseToolbarHeight}} pointerEvents={dateExpanded ? 'none' : 'auto'} aria-hidden={dateExpanded} accessibilityElementsHidden={dateExpanded}>
          <Animated.View style={toolbarDateMotion}>
            <DiscoveryToolbar filters={filters} onChange={setFilters} view={view} onViewChange={setView} onFilters={()=>openPanel(wide?'more':'all')} onCity={()=>openPanel('city')} onHeight={setToolbarHeight} onSearchActivityChange={setSearchActive} keyboardGestureEndRef={keyboardGestureEndRef}
              calendarMotion={calendarMotion}
              onCalendarLayout={event=>{const {x,y}=event.nativeEvent.layout;setDateSource(current=>current.x===x&&current.y===y?current:{x,y});}}
              calendar={<View testID="discovery-calendar-anchor" pointerEvents="none" style={{width:44,height:44}}/>}/>
          </Animated.View>
          </MorphVisibility>
          <DiscoveryDateRibbon filters={filters} onChange={setFilters} onOpenChange={setDateExpanded} expanded={dateExpanded} progress={dateProgress} source={dateSource} calendarMotion={calendarMotion} searching={searching && !wide} center={center}/>
        </View>
      </View>
      <DiscoveryScenes view={view}
        map={<EventsMapPanel events={mapEvents} toolbarHeight={toolbarHeight} onLocationChange={setUserLocation} distance={filters.distance} cityCenter={cityCenters[filters.city] ? { latitude: cityCenters[filters.city]![0], longitude: cityCenters[filters.city]![1] } : null} onOpen={event => { seedEvent(event); navigation.navigate('Event', { id: event.id }); }} loading={events.isFetching} error={events.isError} retry={() => void (events.isFetchNextPageError ? events.fetchNextPage() : events.refetch())} />}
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
          paddingTop: Platform.OS === 'ios' ? Math.max(24, insets.top) + toolbarHeight + 10 : 0,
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
                  setFilters({ ...defaultEventFilters, distance: 50 })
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
          events.isFetchingNextPage ? (
            <ActivityIndicator color={colors.accent} style={{ padding: 20 }} />
          ) : events.isError && displayed.length > 0 ? (
            <Feedback
              title={copy("feedback.loadFailed")}
              busy={events.isFetching}
              retry={() =>
                void (events.isFetchNextPageError
                  ? events.fetchNextPage()
                  : events.refetch())
              }
            />
          ) : undefined
        }
      />}/>
      {Platform.OS !== 'web' && <DiscoverySearchInteraction activityRef={searchActivityRef}
        gestureEndRef={keyboardGestureEndRef} listRef={list} />}
      <Modal
        transparent
        visible={open}
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "#000000b3",
            paddingTop: 64,
            paddingBottom: 12,
            paddingHorizontal: 12,
          }}
        >
          <View style={s.panel}>
            <View style={s.panelHeader}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <SlidersHorizontal size={16} color={colors.accent} />
                <Text
                  style={{
                    color: colors.text,
                    fontSize: 14,
                    fontWeight: "600",
                  }}
                >
                  {copy(panel==='date'?'filters.calendar':panel==='city'?'filters.city':'filters.title')}
                </Text>
              </View>
              <GlassPressable fallback={Pressable}
                accessibilityLabel={copy("common.close")}
                accessibilityRole="button"
                onPress={() => setOpen(false)}
                style={s.close}
              >
                <ActionIcon name="close" size={14} color="white" />
              </GlassPressable>
            </View>
            <ScrollView
              contentContainerStyle={{ padding: 24, paddingTop: 20, gap: 24 }}
            >
              {(panel==='all'||panel==='date')&&<Section title={copy("filters.when")}>
                <View style={s.wrap}>
                  {eventDateFilters.map((date, index) => (
                    <Chip
                      key={date}
                      label={copy(dateKeys[index]!)}
                      active={draft.date === date}
                      onPress={() => {setCalendarOpen(false);setDraft({ ...draft, date,dateFrom:'',dateTo:'' });setFilterError('');}}
                    />
                  ))}
                  {panel==='all'&&<Pressable testID="filters-calendar-toggle" accessibilityRole="button" aria-controls={calendarId}
                    accessibilityLabel={copy('filters.calendar')+(draft.date==='Custom'&&draft.dateFrom?`: ${draft.dateFrom}${draft.dateTo&&draft.dateTo!==draft.dateFrom?' – '+draft.dateTo:''}`:'')}
                    accessibilityState={{expanded:calendarOpen}} aria-expanded={calendarOpen} onPress={()=>setCalendarOpen(value=>!value)}
                    style={[s.chip,{flexDirection:'row',alignItems:'center',gap:6},(calendarOpen||draft.date==='Custom')&&{borderColor:'#ff004499',backgroundColor:'#ff004426'}]}>
                    <CalendarDays size={14} color={colors.text}/><Text style={{fontSize:14,color:colors.text}}>{copy('filters.calendar')}</Text>
                    {draft.date==='Custom'&&draft.dateFrom?<Check size={14} color={colors.text}/>:<ChevronDown size={14} color={colors.text} style={{transform:[{rotate:calendarOpen?'180deg':'0deg'}]}}/>}
                  </Pressable>}
                </View>
                <View nativeID={calendarId} style={{marginTop:16,display:panel==='date'||calendarOpen?'flex':'none'}}>{(panel==='date'||calendarOpen)&&<DiscoveryCalendar from={draft.dateFrom} to={draft.dateTo} onChange={(dateFrom,dateTo)=>{setDraft({...draft,date:dateFrom?'Custom':'See all',dateFrom,dateTo});setFilterError('');}}/>}</View>
              </Section>}
              {(panel==='all'||panel==='city')&&<DashboardDropdown label={copy('filters.city')} testID="discovery-city-field" value={draft.city} onChange={city=>setDraft({...draft,city})} placeholder={copy('filters.allCities')} options={[{value:'',label:copy('filters.allCities')},...eventCities.map(city=>({value:city,label:city}))]}/>}
              {(panel==='all'||panel==='more')&&<><Section title={copy("filters.categories")}>
                <View style={s.wrap}>
                  {categories.map((value) => (
                    <Chip
                      key={value}
                      label={value}
                      active={draft.categories.includes(value)}
                      onPress={() => choose("categories", value)}
                    />
                  ))}
                </View>
              </Section>
              <Section title={copy("filters.vibe")}>
                <View style={s.wrap}>
                  {eventVibes.map((value) => (
                    <Chip
                      key={value}
                      label={value}
                      active={draft.vibes.includes(value)}
                      onPress={() => choose("vibes", value)}
                    />
                  ))}
                </View>
              </Section>
              <Section
                title={
                  copy("filters.distance") +
                  " · " +
                  copy("filters.distanceValue", { distance: draft.distance })
                }
              >
                <DistanceSlider
                  label={copy('filters.distance')}
                  disabled={!draft.city&&!userLocation}
                  value={draft.distance}
                  onChange={(distance) => setDraft({ ...draft, distance })}
                />
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={s.small}>
                    {copy("filters.distanceValue", { distance: 1 })}
                  </Text>
                  <Text style={s.small}>
                    {copy("filters.distanceValue", { distance: 50 })}
                  </Text>
                </View>
                {!draft.city&&!userLocation&&<Text style={s.small}>{copy('filters.distanceHint')}</Text>}
              </Section>
              </>}
            </ScrollView>
            {!!filterError&&<Text accessibilityRole="alert" style={{color:colors.danger,paddingHorizontal:24,paddingBottom:8}}>{filterError}</Text>}
            <View style={s.actions}>
              <Pressable
                accessibilityRole="button"
                style={s.reset}
                onPress={() => {setCalendarOpen(false);setFilterError('');setDraft(panel==='more'?{...draft,categories:[],vibes:[],distance:15}:panel==='date'?{...draft,date:'See all',dateFrom:'',dateTo:''}:panel==='city'?{...draft,city:''}:defaultEventFilters);}}
              >
                <Text style={{ fontSize: 14, color: colors.text }}>
                  {copy("common.reset")}
                </Text>
              </Pressable>
              <UIActionButton
                accessibilityRole="button"
                testID="apply-filters"
                style={s.apply}
                onPress={() => {
                  if(draft.dateFrom&&!draft.dateTo){setCalendarOpen(true);setFilterError(copy('filters.chooseRangeEnd'));return;}
                  setFilters(draft);
                  setOpen(false);
                }}
              >
                <Text
                  style={{ fontSize: 20, fontWeight: "700", color: "white" }}
                >
                  {copy("common.applyFilters")}
                </Text>
              </UIActionButton>
            </View>
          </View>
        </View>
      </Modal>
    </DiscoveryKeyboardArea>
  );
}
function Section({
  title,
  children,
}: React.PropsWithChildren<{ title: string }>) {
  return (
    <View>
      <Text
        style={{
          fontSize: 12,
          fontWeight: "500",
          color: colors.muted,
          letterSpacing: 0.6,
          textTransform: "uppercase",
          marginBottom: 8,
        }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}
function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[
        s.chip,
        active && { borderColor: "#ff004499", backgroundColor: "#ff004426" },
      ]}
    >
      <Text
        style={{ fontSize: 14, color: "#ffffffd9" }}
      >
        {active?'✓ ':''}{label}
      </Text>
    </Pressable>
  );
}
function DistanceSlider({
  value,
  onChange,
  label,
  disabled=false,
}: {
  value: number;
  onChange: (value: number) => void;
  label:string;
  disabled?:boolean;
}) {
  const [width, setWidth] = useState(1);
  const position = (value - 1) / 49;
  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityState={{disabled}}
      accessibilityValue={{ min: 1, max: 50, now: value }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => !disabled&&
        onChange(
          Math.min(
            50,
            Math.max(
              1,
              value + (event.nativeEvent.actionName === "increment" ? 1 : -1),
            ),
          ),
        )
      }
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => !disabled}
      onMoveShouldSetResponder={() => !disabled}
      onResponderGrant={(event) =>
        onChange(
          Math.max(
            1,
            Math.min(
              50,
              Math.round((event.nativeEvent.locationX / width) * 49 + 1),
            ),
          ),
        )
      }
      onResponderMove={(event) =>
        onChange(
          Math.max(
            1,
            Math.min(
              50,
              Math.round((event.nativeEvent.locationX / width) * 49 + 1),
            ),
          ),
        )
      }
      style={{ height: 32, justifyContent: "center" }}
    >
      <View
        pointerEvents="none"
        style={{ height: 4, borderRadius: 2, backgroundColor: "#ffffff33" }}
      >
        <View
          style={{
            height: 4,
            width: (position * 100 + "%") as `${number}%`,
            backgroundColor: colors.accent,
          }}
        />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: Math.max(0, position * (width - 16)),
          width: 16,
          height: 16,
          borderRadius: 8,
          backgroundColor: colors.accent,
        }}
      />
    </View>
  );
}
const s = StyleSheet.create({
  toggle: {
    flexDirection: "row",
    height: 44,
    padding: 4,
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#121418d9",
    borderRadius: 99,
  },
  mode: {
    minWidth: 72,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 99,
  },
  filter: {
    height: 44,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#ffffff1a",
    backgroundColor: "#121418d9",
    borderRadius: 22,
  },
  empty: {
    marginTop: 48,
    paddingHorizontal: 20,
    paddingVertical: 40,
    borderStyle: "dashed",
    borderWidth: 1,
    borderColor: "#ffffff26",
    alignItems: "center",
  },
  panel: {
    flex: 1,
    backgroundColor: "#141414f2",
    borderWidth: 1,
    borderColor: "#ffffff26",
    borderRadius: 8,
    overflow: "hidden",
  },
  panelHeader: {
    paddingHorizontal: 24,
    paddingTop: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  close: {
    height: 32,
    width: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0d",
    alignItems: "center",
    justifyContent: "center",
  },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0d",
  },
  city: {
    padding: 14,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0d",
  },
  small: { fontSize: 11, color: colors.muted },
  actions: {
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderColor: "#ffffff1a",
    flexDirection: "row",
    gap: 12,
  },
  reset: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0d",
  },
  apply: {
    flex: 1.6,
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: 99,
    backgroundColor: colors.accent,
  },
});
