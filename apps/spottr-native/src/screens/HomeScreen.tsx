import type { ScrollViewInstance } from 'react-native';
import { GlassPressable } from '../ui/GlassPressable';
import { GlassButtonGroup } from '../ui/GlassButtonGroup';
import { ActionIcon } from '../ui/ActionIcon';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Search } from "lucide-react-native";
import { useIsFocused, useNavigation, useScrollToTop } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import * as Location from "expo-location";
import { usePreferences } from "../usePreferences";
import { useAuth } from "../auth/AuthProvider";
import { NotificationsBell } from "../notifications/NotificationsBell";
import { useEventClock } from "../data/useEventClock";
import { seedEvent, useHomeEvents, usePromotions } from "../data/queries";
import { RefreshScrollView } from "../ui/RefreshScrollView";
import { WardrobeCard } from "../wardrobe/WardrobeScreen";
import { isLive, type Event } from "../data/events";
import { EventCard } from "../ui/EventCard";
import { PromotionHero } from "../ui/PromotionHero";
import { MotionPressable as Pressable } from "../ui/MotionPressable";
import { Feedback } from "../ui/common";
import { HomeLoading } from '../ui/HomeLoading';
import { Text } from "../ui/Text";
import { Logo } from "../ui/Logo";
import { colors } from "../ui/theme";
import type { RootParamList } from "../navigation/types";
import { mixFeedPromotions, nextPromotionExpiry, promotionIsCurrent } from '@packages/app-core/events/promotions';
import { VisiblePromotion, trackPromotion } from '../ui/VisiblePromotion';
import { useNavbarScroll } from '../navigation/useNavbarScroll';
import { LOCAL_HOME_ENABLED } from '../config.shared';
import { LocalHomeScreen } from './LocalHomeScreen';

const guests = [
  "Party Crasher",
  "Night Owl",
  "Anonymous Raver",
  "Creature of the Night",
];
function distance(lat: number, lon: number, event: Event) {
  if (event.latitude === null || event.longitude === null) return Infinity;
  const rad = (n: number) => (n * Math.PI) / 180;
  const a =
    Math.sin(rad(event.latitude - lat) / 2) ** 2 +
    Math.cos(rad(lat)) *
      Math.cos(rad(event.latitude)) *
      Math.sin(rad(event.longitude - lon) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
/** Focus gates network work without rebuilding the whole Home on each tab tap. */
function HomeActivity({ local = false }: { local?: boolean }) {
  const focused = useIsFocused();
  const { user, ready } = useAuth('account');
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  // Prepare native inputs, recent searches and image views before the push.
  // A visited screen is never demoted to preloaded (RNScreens forbids 2 → 0).
  useEffect(() => {
    if (!focused || Platform.OS !== 'ios') return;
    const idle = requestIdleCallback(() => {
      let root = navigation;
      for (let parent = root.getParent<typeof navigation>(); parent; parent = root.getParent<typeof navigation>()) root = parent;
      const state = root.getState();
      for (const name of ready && !user ? ['Search', 'Auth'] as const : ['Search'] as const) {
        if (!state.routeNames.includes(name) || state.routes.some(route => route.name === name)
          || state.preloadedRoutes.some(route => route.name === name)) continue;
        // The actual opening supplies its own destination (Profile, tickets,
        // safety, etc.); preparation must not leak a default return route.
        if (name === 'Auth') root.preload('Auth');
        else root.preload('Search');
      }
    });
    return () => cancelIdleCallback(idle);
  }, [focused, navigation, ready, user?.id]);
  useHomeEvents(!local && focused);
  usePromotions(!local && focused && ready);
  return null;
}

export function HomeScreen() {
  return LOCAL_HOME_ENABLED ? <LocalHomeScreen header={<HomeHeader />} activity={<HomeActivity local />} /> : <LegacyHomeScreen />;
}

function LegacyHomeScreen() {
  const navbarScroll = useNavbarScroll();
  const reduced = useReducedMotion();
  const { copy } = usePreferences('copy'),
    insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const events = useHomeEvents(false),
    scroll = useRef<ScrollViewInstance>(null);
  useScrollToTop(scroll);
  const promoted = usePromotions(false);
  const [promotionSeed] = useState(() => String(Date.now()));
  const now = useEventClock(undefined, nextPromotionExpiry(promoted.data ?? [], Date.now()));
  const bannerPromotions = useMemo(() => (promoted.data ?? []).filter(p => p.placement === 'home_banner' && promotionIsCurrent(p, Math.max(now, Date.now()))), [promoted.data, now]);
  const feedPromotions = useMemo(() => (promoted.data ?? []).filter(p => p.placement === 'feed' && promotionIsCurrent(p, Math.max(now, Date.now()))), [promoted.data, now]);
  const campaigns = useMemo(() => new Map(feedPromotions.map(p => [p.event.id, p.campaignId])), [feedPromotions]);
  const [refreshing, setRefreshing] = useState(false);
  const [heroRefreshKey, setHeroRefreshKey] = useState(0);
  const refreshPending = useRef(false);
  const refresh = async () => {
    if (refreshPending.current) return;
    refreshPending.current = true;
    setRefreshing(true);
    try {
      await Promise.allSettled([
        events.refetch({ cancelRefetch: false }),
        promoted.refetch({ cancelRefetch: false }),
      ]);
    } finally {
      refreshPending.current = false;
      setRefreshing(false);
      setHeroRefreshKey(current => current + 1);
    }
  };
  const [location, setLocation] = useState<Location.LocationObject | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    void (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") return;
      const value =
        (await Location.getLastKnownPositionAsync({ maxAge: 300000 })) ??
        (await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }));
      if (active) setLocation(value);
    })().catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const today = new Date(now),
    midnight = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + 1,
    ).getTime();
  const { tonight, rails } = useMemo(() => {
    const active = (events.data ?? []).filter((e) => Date.parse(e.endTime) > now);
    const tonight = active.filter((e) => Date.parse(e.startTime) < midnight);
    const live = active.filter((e) => isLive(e, now));
    const upcoming = active
      .filter((e) => Date.parse(e.startTime) > now)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
    const nearby = location
      ? active
          .filter(
            (e) =>
              distance(location.coords.latitude, location.coords.longitude, e) <=
              25,
          )
          .sort(
            (a, b) =>
              distance(location.coords.latitude, location.coords.longitude, a) -
              distance(location.coords.latitude, location.coords.longitude, b),
          )
      : [];
    const rails = [
      { key: "common.liveNow", items: mixFeedPromotions(live, feedPromotions, promotionSeed + ':live', e => isLive(e, now)), date: "Tonight" },
      {
        key: "home.tonight",
        items: mixFeedPromotions(tonight.filter((e) => !isLive(e, now)), feedPromotions, promotionSeed + ':tonight', e => Date.parse(e.startTime) > now && Date.parse(e.startTime) < midnight && Date.parse(e.endTime) > now),
        date: "Tonight",
      },
      { key: "home.nearYou", items: mixFeedPromotions(nearby, feedPromotions, promotionSeed + ':nearby', e => Date.parse(e.endTime) > now && !!location && distance(location.coords.latitude, location.coords.longitude, e) <= 25) },
      { key: "home.upcoming", items: mixFeedPromotions(upcoming, feedPromotions, promotionSeed + ':upcoming', e => Date.parse(e.startTime) > now) },
    ];
    return { tonight, rails };
  }, [events.data, now, midnight, location, feedPromotions, promotionSeed]);
  const open = useCallback((event: Event) => {
    seedEvent(event);
    navigation.navigate("Event", { id: event.id });
  }, [navigation]);
  const more = useCallback((date?: string) =>
    navigation.navigate("Tabs", {
      screen: "Explore",
      params: { date: date ?? "See all" },
    }), [navigation]);
  return (
    <View style={{ flex: 1 }}>
    <HomeActivity />
    <RefreshScrollView
      {...navbarScroll}
      ref={scroll}
      testID="home-list"
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{
        paddingTop: Math.max(24, insets.top),
        paddingBottom: 110,
      }}
      refreshing={refreshing}
      onRefresh={refresh}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ paddingHorizontal: 20 }}>
        <HomeHeader day={today.getDate()} />
        {!(events.isError && !events.data) && <Text style={s.tonight}>
          {events.isPending
            ? copy("common.loading")
            : copy("home.exploreTonight", { count: tonight.length })}
        </Text>}
      </View>
      <View style={{ paddingHorizontal: 20 }}><WardrobeCard /></View>
      {promoted.isPending && !promoted.data ? <HomeLoading hero /> : <PromotionHero
        items={bannerPromotions}
        onOpen={open}
        refreshKey={heroRefreshKey}
        refreshing={refreshing}
      />}
      {events.isPending ? (
        <HomeLoading />
      ) : events.isError && !events.data ? (
        <View style={{ paddingHorizontal: 20 }}><Feedback
          title={copy("home.eventsUnavailable")}
          busy={events.isFetching}
          retry={() => void events.refetch()}
        /></View>
      ) : (
        <Animated.View entering={reduced ? undefined : FadeIn.duration(180)}>
          {events.isError && (
            <View style={{ paddingHorizontal: 20 }}><Feedback
              compact
              title={copy("home.eventsUnavailable")}
              busy={events.isFetching}
              retry={() => void events.refetch()}
            /></View>
          )}
          {rails
            .filter((rail) => rail.items.length || rail.key === "home.upcoming")
            .map((rail) => (
              <HomeEventRail key={rail.key} rail={rail} campaigns={campaigns} now={now} onOpen={open} onMore={more} />
            ))}
        </Animated.View>
      )}
    </RefreshScrollView>
    </View>
  );
}
function HomeHeader({ day = new Date().getDate() }: { day?: number }) {
  const { copy } = usePreferences('copy');
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  return <>
    <View style={s.header}>
      <Logo size={32} />
      <GlassButtonGroup testID="home-header-actions"><HomeNotifications />
        <GlassPressable fallback={Pressable} testID="home-search" accessibilityLabel={copy('search.open')}
          accessibilityRole="button" onPress={() => navigation.navigate('Search')} style={s.search}>
          <ActionIcon name="search" size={16} color={colors.accent} />
        </GlassPressable>
      </GlassButtonGroup>
    </View>
    <HomeGreeting day={day} />
  </>;
}
function HomeGreeting({day}:{day:number}) {
  const {user,ready}=useAuth('account'),{copy}=usePreferences('copy');
  return <Text style={s.greeting}>{ready?copy('home.hello',{name:user?.username||guests[day%4]!}):copy('common.loading')}</Text>;
}
function HomeNotifications() {
  const {user}=useAuth('account');
  return user?<NotificationsBell key={user.id}/>:null;
}
// The minute clock can change rail membership without rebuilding artwork,
// glass, gestures and SVGs for every unchanged event in the other rails.
const HomeRailItem = memo(function HomeRailItem({ event, campaignId, live, onOpen }: {
  event: Event; campaignId?: string; live: boolean; onOpen: (event: Event) => void;
}) {
  const open = useCallback(() => { trackPromotion(campaignId, 'click'); onOpen(event); }, [campaignId, onOpen, event]);
  return <VisiblePromotion campaignId={campaignId}>
    <EventCard promoted={!!campaignId} event={event} live={live} onOpen={open} />
  </VisiblePromotion>;
});
const HomeEventRail = memo(function HomeEventRail({ rail, campaigns, now, onOpen, onMore }: {
  rail: { key: string; items: Event[]; date?: string };
  campaigns: Map<string, string>;
  now: number;
  onOpen: (event: Event) => void;
  onMore: (date?: string) => void;
}) {
  const { copy } = usePreferences('copy');
  const { width } = useWindowDimensions();
  const items = useMemo(() => rail.items.slice(0, 8), [rail.items]);
  return <View style={{ marginTop: 16 }}>
    <View style={s.railHeader}>
      <Text style={s.railTitle}>{copy(rail.key)}</Text>
      <Pressable accessibilityRole="button" onPress={() => onMore(rail.date)} style={{ height: 32, justifyContent: 'center' }}>
        <Text style={s.more}>{copy('common.seeAll')}</Text>
      </Pressable>
    </View>
    {items.length ? <FlatList horizontal data={items}
      initialNumToRender={Math.ceil(width / 236)} maxToRenderPerBatch={2} windowSize={3}
      keyExtractor={event => event.id} showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 20, gap: 16, paddingBottom: 8, paddingTop: 8 }}
      renderItem={({ item }) => <HomeRailItem campaignId={campaigns.get(item.id)} event={item} live={isLive(item, now)} onOpen={onOpen} />}
    /> : <View style={s.empty}><Text style={{ color: colors.muted, fontSize: 14 }}>{copy('home.noUpcoming')}</Text></View>}
  </View>;
});
const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  search: {
    height: 40,
    width: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#ffffff26",
    backgroundColor: "#ffffff0f",
    alignItems: "center",
    justifyContent: "center",
  },
  greeting: {
    color: colors.text,
    fontSize: 20,
    fontWeight: "600",
    lineHeight: 28,
  },
  tonight: { marginTop: 4, color: colors.accent, fontSize: 14 },
  railHeader: {
    paddingHorizontal: 20,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  railTitle: { color: colors.text, fontSize: 16, fontWeight: "600" },
  more: { color: colors.accent, fontSize: 12, fontWeight: "600" },
  empty: {
    margin: 20,
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 20,
    borderStyle: "dashed",
    borderWidth: 1,
    borderColor: "#ffffff26",
  },
});
