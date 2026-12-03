import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Pressable, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useIsFocused, useNavigation, useScrollToTop } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MapPin } from 'lucide-react-native';
import { buildLocalHome, defaultHomeGenres, homeEventSoldOut } from '@packages/app-core/events/localHome';
import type { HomeShortcut, RootParamList } from '../navigation/types';
import { tabBarBottom, tabBarHeight } from '../navigation/tabCapsuleGeometry';
import { useNavbarScroll } from '../navigation/useNavbarScroll';
import { useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../usePreferences';
import { useHomeLocation } from '../data/useHomeLocation';
import { useHomeGenres } from '../data/homeGenres';
import { useLocalCatalog, useLocalPromotions, seedEvent } from '../data/queries';
import { formatDate, type Event } from '../data/events';
import { WardrobeCard } from '../wardrobe/WardrobeScreen';
import { RefreshScrollView } from '../ui/RefreshScrollView';
import { EventBookmark, EventCard } from '../ui/EventCard';
import { VisiblePromotion, trackPromotion } from '../ui/VisiblePromotion';
import { PromotionHero } from '../ui/PromotionHero';
import { EventImage, Feedback } from '../ui/common';
import { HomeLoading } from '../ui/HomeLoading';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { ActionButton } from '../ui/ActionButton';
import { HomeCitySheet, HomeGenreEditor, HomeMusic } from './HomeMusic';

const sectionTitles = { live: 'common.liveNow', tonight: 'home.tonight', nearby: 'home.nearYou', upcoming: 'home.upcoming' };
type SectionKind = keyof typeof sectionTitles;
type HomeItem = { event: Event; campaignId?: string };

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
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>(), scroll = useRef<ScrollViewInstance>(null);
  useScrollToTop(scroll);
  const catalog = useLocalCatalog(place.city, account, ready && active);
  const campaigns = useLocalPromotions(place.city, account, ready && active);
  const preferences = useHomeGenres(active);
  const [genresAtEditorOpen, setEditor] = useState<string[] | null>(null), [citySheet, setCitySheet] = useState(false);
  const genres = useMemo(() => preferences.query.data?.length ? preferences.query.data : defaultHomeGenres(), [preferences.query.data]);
  const [now, setNow] = useState(Date.now);
  const [seed] = useState(() => String(Date.now()));
  const deadlines = useMemo(() => new Map((campaigns.data ?? []).map(campaign => [campaign.campaignId,
    Math.min(Date.parse(campaign.event.endTime), campaign.endsAt ? Date.parse(campaign.endsAt) : Infinity)])), [campaigns.data]);
  const [visit, setVisit] = useState({ active, verifying: false });
  if (active !== visit.active) setVisit({ active, verifying: active });
  const verify = visit.verifying && active;
  useEffect(() => {
    if (!verify) return;
    let current = true;
    setNow(Date.now());
    const requests: Promise<unknown>[] = [];
    if (ready && place.city) requests.push(catalog.refetch({ cancelRefetch: false }), campaigns.refetch({ cancelRefetch: false }));
    if (ready) requests.push(preferences.query.refetch({ cancelRefetch: false }));
    void Promise.allSettled(requests).then(() => { if (current) setVisit({ active: true, verifying: false }); });
    return () => { current = false; };
  }, [verify, ready, place.city, catalog.refetch, campaigns.refetch, preferences.query.refetch]);
  const local = useMemo(() => buildLocalHome({
    events: catalog.isError ? undefined : catalog.data, campaigns: campaigns.isError ? undefined : campaigns.data, city: place.city ?? '',
    coords: place.coords, genres: genresAtEditorOpen ?? genres, signedIn: !!account, now, seed,
  }), [catalog.data, catalog.isError, campaigns.data, campaigns.isError, place.city, place.coords, genresAtEditorOpen, genres, account, now, seed]);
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
  const failure = catalog.isError || campaigns.isError;
  const blocked = !!genresAtEditorOpen || citySheet || verify || !active;
  return <View style={s.root}><RefreshScrollView {...navbarScroll} ref={scroll} testID="home-list"
    contentContainerStyle={{ paddingTop: Math.max(safe.top, 24), paddingBottom: tabBarHeight + Math.max(tabBarBottom, safe.bottom) + 24 }}
    refreshing={refreshing} onRefresh={refresh} showsVerticalScrollIndicator={false}>
    <View style={s.gutter}>{header}
      {place.city && <View style={s.place}><MapPin size={14} color={colors.muted} />
        <Text testID="home-city-label" style={s.muted}>{place.status === 'confirmed' ? place.city : copy('localHome.savedCity', { city: place.city })}</Text>
      </View>}
      {place.city && catalog.data && !catalog.isError && <Text style={s.count}>{copy('home.exploreTonight', { count: local.tonightCount })}</Text>}
    </View>
    <View style={s.gutter}><WardrobeCard /></View>
    {!place.city && place.status !== 'loading' ? <View style={[s.message, s.gutter]}>
      <Text style={s.muted}>{copy('localHome.' + place.status)}</Text>
      <ActionButton title={copy('localHome.chooseCity')} onPress={() => setCitySheet(true)} testID="home-city-choose" />
      <ActionButton size="compact" tone="ghost" title={copy('common.retry')} onPress={() => void place.refresh(true)} />
    </View> : <>
      {failure ? <View style={s.gutter}><Feedback title={copy('home.eventsUnavailable')} retry={() => void refresh()} /></View>
        : local.heroState === 'empty' && place.city ? <View style={[s.message, s.gutter]}>
          <Text style={s.muted}>{copy('localHome.empty', { city: place.city })}</Text>
          <ActionButton title={copy('localHome.explore')} onPress={() => explore()} />
        </View> : verify || local.heroState === 'pending' || !place.city ? <HomeLoading hero /> : null}
      <PromotionHero key={place.city ?? ''} local items={failure || verify ? [] : local.hero} onOpen={open} covered={blocked}
        refreshKey={refreshKey} refreshing={refreshing} />
    </>}
    {place.city && place.status !== 'confirmed' && place.status !== 'loading' && <Pressable accessibilityRole="button"
      testID="home-city-choose" style={[s.gutter, s.changeCity]} onPress={() => setCitySheet(true)}><Text style={s.link}>{copy('localHome.chooseCity')}</Text></Pressable>}
    {preferences.query.data !== undefined
      ? <HomeMusic genres={genresAtEditorOpen ?? genres} canExplore={!!place.city} onEdit={() => setEditor([...genres])} onGenre={genre => explore('genre', genre)} />
      : preferences.query.isError ? <View style={s.gutter}><Feedback title={copy('feedback.loadFailed')} retry={() => void preferences.query.refetch()} /></View> : null}
    {!!place.city && !failure && local.rails.map(rail => rail.items.length > 0 && <HomeSection key={rail.kind}
      kind={rail.kind} now={now} items={rail.items} hasMore={rail.total > rail.items.length} onMore={() => explore(rail.kind)} open={open} enabled={!blocked} deadlines={deadlines} />)}
  </RefreshScrollView>
  {genresAtEditorOpen && <HomeGenreEditor genres={genresAtEditorOpen} save={preferences.save} onClose={() => setEditor(null)} />}
  {citySheet && <HomeCitySheet city={place.city} choose={place.choose} onClose={() => setCitySheet(false)} />}
  </View>;
}

function HomeSection({ kind, now, items, hasMore, onMore, open, enabled, deadlines }: {
  kind: SectionKind; now: number; items: HomeItem[]; hasMore: boolean; onMore: () => void; open: (event: Event) => void; enabled: boolean;
  deadlines: Map<string, number>;
}) {
  const { copy } = usePreferences('copy'), { width, fontScale } = useWindowDimensions();
  const until = (item: HomeItem) => item.campaignId ? deadlines.get(item.campaignId) : undefined;
  const openItem = (item: HomeItem) => {
    if (!enabled) return;
    trackPromotion(item.campaignId, 'click', until(item));
    open(item.event);
  };
  const row = (item: HomeItem, grid: boolean) => <VisiblePromotion key={item.event.id} enabled={enabled} campaignId={item.campaignId} until={until(item)}
    style={grid ? { width: fontScale > 1.4 ? '100%' : '48%' } : undefined}>
    <HomeCompactCard item={item} soldOut={homeEventSoldOut(item.event, now)} kind={kind} onOpen={() => openItem(item)} />
  </VisiblePromotion>;
  return <View style={s.section} testID={'home-section-' + kind}>
    <View style={[s.heading, s.gutter]}><Text accessibilityRole="header" style={s.title}>{copy(sectionTitles[kind])}</Text>
      {hasMore && <Pressable accessibilityRole="button" onPress={onMore} style={s.more}><Text style={s.link}>{copy('common.seeAll')}</Text></Pressable>}
    </View>
    {kind === 'tonight' ? <FlatList data={items} horizontal keyExtractor={item => item.event.id} showsHorizontalScrollIndicator={false}
      initialNumToRender={Math.ceil(width / 236)} windowSize={3} contentContainerStyle={[s.gutter, { gap: 12 }]}
      renderItem={({ item }) => <VisiblePromotion enabled={enabled} campaignId={item.campaignId} until={until(item)}><EventCard event={item.event}
        live={false} soldOut={homeEventSoldOut(item.event, now)} promoted={!!item.campaignId} onOpen={() => openItem(item)} />
      </VisiblePromotion>} />
      : <View style={[s.gutter, kind === 'nearby' ? s.grid : s.rows]}>{items.map(item => row(item, kind === 'nearby'))}</View>}
  </View>;
}

function HomeCompactCard({ item: { event, campaignId }, kind, soldOut, onOpen }: { item: HomeItem; kind: SectionKind; soldOut: boolean; onOpen: () => void }) {
  const { copy, language } = usePreferences('copy');
  const grid = kind === 'nearby', date = formatDate(event.startTime, language, true, { timeSeparator: ' · ' });
  return <View style={grid ? s.gridCard : s.row}>
    <Pressable accessibilityRole="button" accessibilityLabel={event.title} onPress={onOpen} style={grid ? { gap: 8 } : s.rowBody}>
      <View style={grid ? s.poster : s.thumb}><EventImage uri={event.bannerUrl} style={StyleSheet.absoluteFill} /></View>
      <View style={[s.info, grid && { paddingRight: 30 }]}>
        <Text style={kind === 'live' ? s.live : s.meta}>{[kind === 'live' ? copy('common.liveNow') : date,
          campaignId ? copy('promotions.sponsored') : '', soldOut ? copy('checkout.soldOut') : ''].filter(Boolean).join(' · ')}</Text>
        <Text numberOfLines={2} style={s.eventTitle}>{event.title}</Text>
        <Text numberOfLines={2} style={s.meta}>{event.locationName || copy('events.locationUnknown')}</Text>
      </View>
    </Pressable>
    <View style={grid ? s.gridBookmark : undefined}><EventBookmark event={event} /></View>
  </View>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg }, gutter: { paddingHorizontal: 20 },
  place: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  muted: { color: colors.muted, fontSize: 14 }, count: { color: colors.accent, fontSize: 14, marginTop: 4 },
  message: { marginHorizontal: 20, marginTop: 20, paddingVertical: 22, gap: 12, borderRadius: 22, backgroundColor: '#19191d' },
  section: { marginTop: 24, gap: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', flexShrink: 1 },
  more: { minHeight: 44, justifyContent: 'center' }, link: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  changeCity: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  grid: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 16 },
  rows: { gap: 12 }, row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 68 },
  rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  thumb: { width: 68, height: 68, borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden' },
  poster: { width: '100%', aspectRatio: 1.05, borderRadius: 18, borderCurve: 'continuous', overflow: 'hidden' },
  gridCard: { gap: 8 }, gridBookmark: { position: 'absolute', right: 0, bottom: 12 },
  info: { flex: 1, gap: 3 }, eventTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  meta: { color: colors.muted, fontSize: 12 }, live: { color: colors.accent, fontSize: 12, fontWeight: '600' },
});
