import { usePageInsets } from '../ui/usePageInsets';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, FlatList, Platform, Pressable, StyleSheet, View, useWindowDimensions, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { useIsFocused, useNavigation, useScrollToTop } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MapPin } from 'lucide-react-native';
import { buildLocalHome, defaultHomeGenres, homeEventSoldOut } from '@packages/app-core/events/localHome';
import type { HomeGenrePreferences } from '@packages/app-core/events/homeGenrePreferences';
import type { HomeShortcut, RootParamList } from '../navigation/types';
import { tabPageInsets } from '../navigation/tabCapsuleGeometry';
import { useNavbarScroll } from '../navigation/useNavbarScroll';
import { useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../usePreferences';
import { useHomeLocation } from '../data/useHomeLocation';
import { useHomeGenres } from '../data/homeGenres';
import { useLocalCatalog, useLocalPromotions, seedEvent } from '../data/queries';
import { ApiError } from '../data/http';
import { StagingWake, stagingWake } from '../staging/StagingWake';
import { isLive, type Event } from '../data/events';
import { WardrobeCard } from '../wardrobe/WardrobeScreen';
import { RefreshScrollView } from '../ui/RefreshScrollView';
import { EventBookmark, EventCard } from '../ui/EventCard';
import { EventBrowseCard } from '../ui/EventBrowseCard';
import { VisiblePromotion, trackPromotion } from '../ui/VisiblePromotion';
import { PromotionHero } from '../ui/PromotionHero';
import { Feedback } from '../ui/common';
import { HomeLoading } from '../ui/HomeLoading';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { ActionButton } from '../ui/ActionButton';
import { HomeCitySheet, HomeGenreEditor, HomeMusic } from './HomeMusic';

const sectionTitles = { live: 'common.liveNow', tonight: 'home.tonight', nearby: 'home.nearYou', upcoming: 'home.upcoming' };
const fallbackGenres = defaultHomeGenres();
type SectionKind = keyof typeof sectionTitles;
type HomeItem = { event: Event; campaignId?: string; distanceKm?: number };

export function LocalHomeScreen({ header, activity }: { header: React.ReactNode; activity: React.ReactNode }) {
  const { user, ready } = useAuth('account');
  const focused = useIsFocused(), [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);
  const active = focused && foreground;
  const place = useHomeLocation(active);
  return <>{activity}<HomeContent key={user?.id ?? 'guest'} header={header} active={active} account={user?.id} ready={ready} place={place} /></>;
}

function HomeContent({ header, active, account, ready, place }: {
  header: React.ReactNode; active: boolean; account?: string; ready: boolean; place: ReturnType<typeof useHomeLocation>;
}) {
  const { copy } = usePreferences('copy'), safe = useSafeAreaInsets(), navbarScroll = useNavbarScroll();
  const gutter = { paddingHorizontal: usePageInsets().gutter };
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>(), scroll = useRef<ScrollViewInstance>(null);
  useScrollToTop(scroll);
  const catalog = useLocalCatalog(place.city, account, ready && active);
  const campaigns = useLocalPromotions(place.city, account, ready && active);
  // Both sources describe one local market. During refresh keep the last pair on
  // screen until both queries settle, but never borrow data across markets.
  const incoming = useMemo(() => ({
    city: place.city, events: catalog.data, campaigns: campaigns.data, campaignsFailed: campaigns.isError,
  }), [place.city, catalog.data, campaigns.data, campaigns.isError]);
  const [committed, setCommitted] = useState<typeof incoming>();
  const updating = catalog.isFetching || campaigns.isFetching;
  useEffect(() => {
    if (!updating && !catalog.isPending && !campaigns.isPending) setCommitted(incoming);
  }, [incoming, updating, catalog.isPending, campaigns.isPending]);
  const snapshot = updating && committed && committed.city === place.city ? committed : incoming;
  const preferences = useHomeGenres(active);
  const [genresAtEditorOpen, setEditor] = useState<HomeGenrePreferences | null>(null), [citySheet, setCitySheet] = useState(false);
  useEffect(() => {
    if (active && !place.city && place.status !== 'loading') setCitySheet(true);
  }, [active, place.city, place.status]);
  const music = preferences.query.data;
  const editRef = useRef<ViewInstance>(null);
  const closeGenres = () => {
    setEditor(null);
    requestAnimationFrame(() => {
      if (!editRef.current) return;
      if (Platform.OS === 'web') editRef.current.focus();
      else AccessibilityInfo.sendAccessibilityEvent(editRef.current, 'focus');
    });
  };
  const [now, setNow] = useState(Date.now);
  const [seed] = useState(() => String(Date.now()));
  const deadlines = useMemo(() => new Map((snapshot.campaigns ?? []).map(campaign => [campaign.campaignId,
    Math.min(Date.parse(campaign.event.endTime), campaign.endsAt ? Date.parse(campaign.endsAt) : Infinity)])), [snapshot.campaigns]);
  const [visit, setVisit] = useState({ active, verifying: false });
  if (active !== visit.active) {
    setVisit({ active, verifying: active });
    // Drop slides that expired while Home was covered before the first visible frame.
    if (active) setNow(Date.now());
  }
  const verify = visit.verifying && active;
  useEffect(() => {
    if (!verify) return;
    let current = true;
    const requests: Promise<unknown>[] = [];
    if (ready && place.city) requests.push(catalog.refetch({ cancelRefetch: false }), campaigns.refetch({ cancelRefetch: false }));
    if (ready) requests.push(preferences.query.refetch({ cancelRefetch: false }));
    void Promise.allSettled(requests).then(() => { if (current) setVisit({ active: true, verifying: false }); });
    return () => { current = false; };
  }, [verify, ready, place.city, catalog.refetch, campaigns.refetch, preferences.query.refetch]);
  const local = useMemo(() => buildLocalHome({
    ...snapshot, campaignsPending: verify || updating, city: place.city ?? '',
    coords: place.coords, genres: music?.genres ?? fallbackGenres, signedIn: !!account, now, seed,
  }), [snapshot, verify, updating, place.city, place.coords, music, account, now, seed]);
  useEffect(() => {
    if (!active || !local.nextChangeAt) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1, Math.min(2_147_000_000, local.nextChangeAt - Date.now() + 1)));
    return () => clearTimeout(timer);
  }, [active, local.nextChangeAt]);
  const refreshingRef = useRef(false), [refreshing, setRefreshing] = useState(false), [refreshKey, setRefreshKey] = useState(0);
  const refresh = async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const requests: Promise<unknown>[] = [place.refresh(), preferences.query.refetch({ cancelRefetch: false })];
      if (place.city) requests.push(catalog.refetch({ cancelRefetch: false }), campaigns.refetch({ cancelRefetch: false }));
      await Promise.allSettled(requests);
      setNow(Date.now()); setRefreshKey(key => key + 1);
    } finally { refreshingRef.current = false; setRefreshing(false); }
  };
  const open = useCallback((event: Event) => {
    if (Date.parse(event.endTime) <= Date.now()) return;
    seedEvent(event);
    navigation.navigate('Event', { id: event.id });
  }, [navigation]);
  const explore = (kind?: HomeShortcut['kind'], genre?: string) => {
    const home = kind && place.city ? { kind, genre, city: place.city, coords: place.coords ?? undefined, visit: Date.now() } : undefined;
    navigation.navigate('Tabs', { screen: 'Explore', params: home ? { home } : { manualVisit: Date.now() } });
  };
  const failure = (catalog.isError && !snapshot.events) || (snapshot.campaignsFailed && local.heroState === 'pending');
  const unavailable = !!stagingWake && catalog.error instanceof ApiError && catalog.error.status === 503;
  const blocked = !!genresAtEditorOpen || citySheet || verify || !active;
  const renderRails = (carousel: boolean) => !!place.city && local.railsReady &&
    local.rails.filter(rail => rail.carousel === carousel).map(rail => <HomeSection key={rail.kind === 'live' ? 'tonight' : rail.kind}
      kind={rail.kind} now={now} items={rail.items}
      onMore={() => explore(rail.kind === 'tonight' ? 'homeTonight' : rail.kind)} open={open} enabled={!blocked} deadlines={deadlines} />);
  return <View style={s.root}><RefreshScrollView {...navbarScroll} ref={scroll} testID="home-list"
    contentContainerStyle={tabPageInsets(safe)}
    refreshing={refreshing} onRefresh={refresh} showsVerticalScrollIndicator={false}>
    <View testID="home-heading" style={gutter}>{header}
      {place.city && snapshot.events && <Text style={s.count}>{copy('home.exploreTonight', { count: local.tonightCount })}</Text>}
    </View>
    {!place.city ? <View testID="home-location-loading" accessibilityState={{ busy: true }}>
      <HomeLoading hero /><HomeLoading />
    </View> : <>
    <View style={gutter}><WardrobeCard /></View>
      {stagingWake && <View style={gutter}><StagingWake config={stagingWake} active={active} unavailable={unavailable} retry={refresh} /></View>}
      {unavailable ? null : failure ? <View style={gutter}><Feedback title={copy('home.eventsUnavailable')} retry={() => void refresh()} /></View>
        : local.heroState === 'empty' && place.city ? <View style={[s.message, gutter]}>
          <Text style={s.muted}>{copy('localHome.empty', { city: place.city })}</Text>
          <ActionButton title={copy('localHome.explore')} onPress={() => explore()} />
        </View> : local.heroState === 'pending' || !place.city ? <HomeLoading hero /> : null}
      <PromotionHero key={place.city ?? ''} local items={local.hero} onOpen={open} covered={blocked}
        refreshKey={refreshKey} refreshing={refreshing} />
    {renderRails(true)}
    {music
      ? <HomeMusic preferences={music} editRef={editRef} canExplore={!!place.city} onEdit={() => setEditor(music)} onGenre={genre => explore('genre', genre)} />
      : preferences.query.isError && !unavailable ? <View style={gutter}><Feedback title={copy('feedback.loadFailed')} retry={() => void preferences.query.refetch()} /></View> : null}
    {renderRails(false)}
    {place.city && place.status !== 'confirmed' && place.status !== 'loading' &&
      <Pressable accessibilityRole="button" accessibilityHint={copy('localHome.chooseCity')} testID="home-city-choose"
        style={[gutter, s.changeCity]} onPress={() => setCitySheet(true)}>
        <MapPin size={14} color={colors.muted} /><Text style={s.muted}>{copy('localHome.savedCity', { city: place.city })}</Text>
      </Pressable>}
    </>}
  </RefreshScrollView>
  {genresAtEditorOpen && music && <HomeGenreEditor initial={genresAtEditorOpen} current={music} save={preferences.save} onClose={closeGenres} />}
  {citySheet && <HomeCitySheet city={place.city} choose={place.choose} onClose={() => setCitySheet(false)}
    status={place.status} retry={() => void place.refresh(true)} />}
  </View>;
}

function HomeSection({ kind, now, items, onMore, open, enabled, deadlines }: {
  kind: SectionKind; now: number; items: HomeItem[]; onMore: () => void; open: (event: Event) => void; enabled: boolean;
  deadlines: Map<string, number>;
}) {
  const gutter = { paddingHorizontal: usePageInsets().gutter };
  const { copy, language } = usePreferences('copy'), { width, fontScale } = useWindowDimensions();
  const [viewportWidth, setViewportWidth] = useState(0), [contentWidth, setContentWidth] = useState(0);
  const overflow = viewportWidth > 0 && contentWidth > viewportWidth + 1;
  const columns = fontScale > 1.4 ? 1 : 2;
  const until = (item: HomeItem) => item.campaignId ? deadlines.get(item.campaignId) : undefined;
  const openItem = (item: HomeItem) => {
    trackPromotion(item.campaignId, 'click', until(item));
    open(item.event);
  };
  const card = (item: HomeItem, landscape: boolean) => <VisiblePromotion enabled={enabled} campaignId={item.campaignId} until={until(item)}>
    <EventCard event={item.event} landscape={landscape} distance={formatDistance(item.distanceKm, language)}
      live={isLive(item.event, now)} soldOut={homeEventSoldOut(item.event, now)} promoted={!!item.campaignId} onOpen={() => openItem(item)} />
  </VisiblePromotion>;
  return <View style={s.section} testID={'home-section-' + kind}>
    <View style={[s.heading, gutter]}><Text accessibilityRole="header" style={s.title}>{copy(sectionTitles[kind])}</Text>
      <Pressable accessibilityRole="button" onPress={onMore} style={s.more}><Text style={s.link}>{copy('common.seeAll')}</Text></Pressable>
    </View>
    {kind === 'nearby' ? <View style={[gutter, s.grid]}>
      {items.map((item, index) => {
        if (index % columns !== 0) return null;
        return <View key={item.event.id} style={s.gridRow}>
          {items.slice(index, index + columns).map(entry => <VisiblePromotion key={entry.event.id}
            style={columns === 2 ? s.gridCell : s.fullCell} enabled={enabled} campaignId={entry.campaignId} until={until(entry)}>
            <EventBrowseCard fill event={entry.event} promoted={!!entry.campaignId} distanceLabel={formatDistance(entry.distanceKm, language)}
              soldOut={homeEventSoldOut(entry.event, now)} onOpen={() => openItem(entry)} />
            <View style={s.gridBookmark}><EventBookmark event={entry.event} largeTarget /></View>
          </VisiblePromotion>)}
          {columns === 2 && index + 1 === items.length && <View style={s.gridCell} />}
        </View>;
      })}
    </View> : items.length === 1 ? <View style={gutter} testID={'home-single-' + kind}>{card(items[0]!, true)}</View>
      : <FlatList testID={'home-carousel-' + kind} data={items} horizontal keyExtractor={item => item.event.id} showsHorizontalScrollIndicator={false}
      scrollEnabled={overflow} bounces={overflow} alwaysBounceHorizontal={false}
      onLayout={e => setViewportWidth(e.nativeEvent.layout.width)} onContentSizeChange={setContentWidth}
      initialNumToRender={Math.ceil(width / 236)} windowSize={3} contentContainerStyle={[gutter, { gap: 12 }]}
      renderItem={({ item }) => card(item, false)} />}
  </View>;
}

function formatDistance(km: number | undefined, language: string) {
  if (km === undefined) return undefined;
  const meters = km < 1;
  return new Intl.NumberFormat(language, { style: 'unit', unit: meters ? 'meter' : 'kilometer', maximumFractionDigits: meters ? 0 : 1 })
    .format(meters ? km * 1000 : km);
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  muted: { color: colors.muted, fontSize: 14 }, count: { color: colors.accent, fontSize: 14, marginTop: 4 },
  message: { marginHorizontal: 20, marginTop: 20, paddingVertical: 22, gap: 12, borderRadius: 22, backgroundColor: '#19191d' },
  section: { marginTop: 24, gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', flexShrink: 1 },
  more: { minHeight: 44, justifyContent: 'center' }, link: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  changeCity: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 20, minHeight: 44 },
  grid: { gap: 20 }, gridRow: { flexDirection: 'row', gap: 12 },
  gridCell: { flex: 1, maxWidth: '48.5%' }, fullCell: { flex: 1 },
  gridBookmark: { position: 'absolute', right: 0, bottom: 0 },
});
