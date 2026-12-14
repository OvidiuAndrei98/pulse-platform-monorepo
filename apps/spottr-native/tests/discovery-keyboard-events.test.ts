import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import type { TabsParamList } from '../src/navigation/types';
const { find, hooks, modules } = require('../../pulse-app/scripts/helpers/qaHarness.cjs');

test('native keyboard subscriptions use latest callbacks and release every listener', () => {
  for (const platform of ['ios', 'android']) {
    const h = hooks(), react = { ...h.react, useLayoutEffect: h.react.useEffect };
    const subscriptions = new Map<string, () => void>(), calls: string[] = [], worklets: unknown[] = [];
    let removed = 0;
    const { useSearchKeyboardEvents } = modules({
      react,
      'react-native': { Platform: { OS: platform }, Keyboard: { addListener: (name: string, fn: () => void) => {
        subscriptions.set(name, fn); return { remove: () => { subscriptions.delete(name); removed++; } };
      } } },
      'react-native-keyboard-controller': { useGenericKeyboardHandler: (...args: unknown[]) => worklets.push(args) },
    }).load(path.resolve(__dirname, '../src/screens/useSearchKeyboardEvents.native.ts'));
    let generation = 1;
    const handlers = { onInteractive: () => {} };
    const render = () => h.render(() => {
      const current = generation;
      useSearchKeyboardEvents(handlers, {
        onWillHide: () => calls.push('will:' + current), onDidHide: () => calls.push('hide:' + current), onDidShow: () => calls.push('show:' + current),
      });
    });
    render(); generation = 2; render();
    subscriptions.get('keyboardDidShow')!(); subscriptions.get('keyboardWillHide')?.(); subscriptions.get('keyboardDidHide')!();
    assert.deepEqual(calls, platform === 'ios' ? ['show:2', 'will:2', 'hide:2'] : ['show:2', 'hide:2']);
    assert.ok(worklets.every(args => (args as unknown[]).length === 1), 'Native worklets receive no web dependency arrays');
    h.unmount(); assert.equal(subscriptions.size, 0); assert.equal(removed, platform === 'ios' ? 3 : 2);
  }
});

test('gesture area links the native Search input without visible accessory height or swipe reopening', () => {
  const { DiscoveryKeyboardArea } = modules({
    react: {}, 'react-native-keyboard-controller': { KeyboardGestureArea: 'KeyboardGestureArea' },
  }).load(path.resolve(__dirname, '../src/screens/DiscoveryKeyboardArea.native.tsx'));
  const child = { type: 'content' }, style = { flex: 1 };
  const area = DiscoveryKeyboardArea({ children: child, style });
  assert.equal(area.props.textInputNativeID, 'discovery-search'); assert.equal(area.props.offset, 0);
  assert.equal(area.props.showOnSwipeUp, false); assert.equal(area.props.interpolator, 'ios');
  assert.equal(area.props.children, child); assert.equal(area.props.style, style);
});

test('Search captures keyboard drags without scrolling or remounting native results', () => {
  const h = hooks(), empty = () => {};
  const route: { params?: TabsParamList['Explore'] } = {};
  let tabPress = empty;
  const navigation = { navigate() {}, isFocused: () => false, addListener(name: string, handler: () => void) {
    assert.equal(name, 'tabPress');
    tabPress = handler;
    return () => { tabPress = empty; };
  } };
  const localEvent = { id: 'local', title: 'Local Techno', city: 'Bucuresti', category: 'TECHNO', startTime: '2099-01-01', endTime: '2099-01-02' };
  const manualRows=[{...localEvent,id:'known-party',latitude:44,longitude:26}];
  const manualQuery={data:{},hasNextPage:false};
  let paginationCalls = 0, scrollTarget: any;
  const { DiscoveryScreen } = modules({
    react: h.react,
    'react-native': { Platform: { OS: 'ios' }, View: 'View', ScrollView: 'ScrollView', FlatList: 'FlatList',
      Modal: 'Modal', Pressable: 'Pressable', Keyboard: { dismiss: empty }, StyleSheet: { create: (x: unknown) => x, absoluteFill: {} },
      useWindowDimensions: () => ({ width: 390, height: 844 }) },
    'react-native-reanimated': { default: { View: 'AnimatedView' }, useSharedValue: (value: unknown) => h.react.useRef({ value }).current,
      useDerivedValue: (read: () => unknown) => ({ get value() { return read(); } }), useAnimatedReaction: empty,
      useAnimatedStyle: (factory: () => unknown) => factory() },
    'lucide-react-native': { SlidersHorizontal: 'SlidersHorizontal' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 60, bottom: 34, left: 0, right: 0 }) },
    '@react-navigation/native': { useNavigation: () => navigation, useRoute: () => route, useScrollToTop: (target: any) => { scrollTarget = target; } },
    '../usePreferences': { usePreferences: () => ({ copy: (s: string) => s }) },
    '../auth/AuthProvider': { useAuth: (scope: string) => { assert.equal(scope, 'account'); return {}; } },
    '../data/events': { categories: [] },
    '../data/queries': { useEvents: () => ({ query: manualQuery, items: manualQuery.hasNextPage?[]:manualRows, loadMore: () => { paginationCalls++; } }), usePromotions: () => ({ data: [] }),
      useLocalCatalog: (city: string | null) => ({ data: city ? [localEvent] : undefined }), useLocalPromotions: () => ({ data: [] }), seedEvent: empty },
    '../data/useEventClock': { useEventClock: () => Date.now() },
    '../ui/AccentPressable': { AccentPressable: 'AccentPressable' }, '../ui/GlassPressable': { GlassPressable: 'GlassPressable' },
    '../ui/ActionButton': { ActionButton: 'ActionButton' },
    '../ui/ActionIcon': { ActionIcon: 'ActionIcon' }, '../ui/Text': { Text: 'Text' }, '../ui/theme': { colors: {} },
    '../ui/common': { Feedback: 'Feedback', Loading: 'Loading', webListScrollProps: () => ({}) },
    '../ui/EventBrowseCard': { EventBrowseCard: 'EventBrowseCard' }, '../ui/VisiblePromotion': { VisiblePromotion: 'VisiblePromotion' },
    '../map/EventsMapPanel': { EventsMapPanel: 'EventsMapPanel' },
    '../navigation/useNavbarScroll': { useNavbarScroll: () => ({}) },
    '@tanstack/react-query': { useQuery: () => ({ data: [] }) }, '../data/api': { eventsApi: {} },
    '@packages/app-core/events/dateFilters': { getEventDateRange: () => ({}) },
    './useDebouncedDiscoverySearch': { useDebouncedDiscoverySearch: (q: string) => q },
    '../ui/useReducedMotionPreference': { useReducedMotionPreference: () => false },
    './DiscoveryToolbar': { DiscoveryToolbar: 'DiscoveryToolbar' }, './DiscoveryFiltersSheet': { DiscoveryFiltersSheet: 'DiscoveryFiltersSheet' },
    './DiscoveryScenes': { DiscoveryScenes: h.react.forwardRef((props: any) => ({ type: 'View', props: { children: [props.list, props.view === 'map' ? props.map : null] } })) },
    './DiscoveryDateRibbon': { DiscoveryDateRibbon: 'DiscoveryDateRibbon' },
    './MorphVisibility': { MorphVisibility: 'MorphVisibility' },
    './DiscoveryKeyboardArea': { DiscoveryKeyboardArea: 'DiscoveryKeyboardArea' },
    './DiscoverySearchInteraction': { DiscoverySearchInteraction: 'DiscoverySearchInteraction' },
  }).load(path.resolve(__dirname, '../src/screens/DiscoveryScreen.tsx'));
  const render = () => h.render(DiscoveryScreen), byID = (root: any, id: string) => find(root, (n: any) => n.props?.testID === id);
  const toolbar = (root: any) => find(root, (n: any) => n.type === 'DiscoveryToolbar');
  let root = render(), list = byID(root, 'events-list'), resets = 0;
  const header = find(root, (n: any) => n.type === 'View' && n.props.style?.position === 'absolute' && n.props.style?.zIndex === 10);
  assert.equal(root.props.style.paddingTop,0,'The iOS viewport extends beneath the header');
  assert.equal(header.props.style.position,'absolute');
  assert.equal(header.props.style.backgroundColor,undefined,'No opaque header backdrop');
  assert.equal(header.props.style.top, 68, 'The header clears the safe area by 8pt');
  assert.equal(list.props.contentContainerStyle.paddingTop, header.props.style.top + 64, 'Only the initial content is inset below the controls');
  const ref = list.props.ref; let scrollEnabled = true;
  ref.current = { getNativeScrollRef: () => ({ setNativeProps: (props: any) => { scrollEnabled=props.scrollEnabled; } }), scrollToOffset: () => resets++ };
  const interaction = find(root, (n: any) => n.type === 'DiscoverySearchInteraction');
  const ih=hooks();
  const { DiscoverySearchInteraction }=modules({
    react: { ...ih.react, useLayoutEffect: ih.react.useEffect },
    'react-native': { Platform:{OS:'ios'}, ScrollView:'ScrollView', View:'View', StyleSheet:{absoluteFill:{}} },
  }).load(path.resolve(__dirname,'../src/screens/DiscoverySearchInteraction.tsx'));
  const gestureRender=()=>ih.render(()=>DiscoverySearchInteraction(interaction.props));
  let gesture=gestureRender(); const gestureRef=gesture.props.ref;
  assert.equal(gesture.props.pointerEvents,'none'); assert.equal(gesture.props.scrollEnabled,false);
  toolbar(root).props.onSearchActivityChange(true); gesture=gestureRender();
  const duringSearch = render(), calendar = find(duringSearch, (n: any) => n.type === 'DiscoveryDateRibbon');
  assert.equal(calendar.props.searching, true);
  assert.equal(calendar.props.hidden, undefined, 'The calendar stays mounted and returns before the Search closing tail completes');
  assert.equal(calendar.props.calendarMotion, toolbar(duringSearch).props.calendarMotion, 'Calendar receives exactly the Filters pose on the UI thread');
  assert.equal(scrollEnabled,false); assert.equal(gesture.props.ref,gestureRef); assert.equal(resets,0);
  assert.equal(gesture.props.pointerEvents,'auto');
  let releases=0;
  toolbar(root).props.keyboardGestureEndRef.current=()=>releases++;
  gesture.props.onScrollEndDrag(); assert.equal(releases,1);
  assert.equal(gesture.props.keyboardDismissMode,'interactive'); assert.equal(gesture.props.keyboardShouldPersistTaps,'never');
  assert.ok(header.props.style.zIndex>gesture.props.style[1].zIndex);
  assert.equal(find(gesture,(n:any)=>n.type==='FlatList'||n.type==='EventsMapPanel'),undefined);
  toolbar(root).props.onSearchActivityChange(false); gesture=gestureRender();
  assert.equal(scrollEnabled,true); assert.equal(gesture.props.pointerEvents,'none'); assert.equal(resets,0);
  assert.equal(gesture.props.ref,gestureRef,'Closing keeps the recognizer ready for the next opening');
  toolbar(root).props.onViewChange('map'); root=render();
  assert.ok(find(root,(n:any)=>n.type==='EventsMapPanel'));
  const mapRows=(screen:any)=>find(screen,(n:any)=>n.type==='EventsMapPanel').props.events;
  assert.equal(mapRows(root)[0].id,'known-party');
  manualQuery.hasNextPage=true;
  assert.equal(mapRows(render())[0].id,'known-party','A partial refresh preserves the last complete map and selected card');
  toolbar(root).props.onChange({...toolbar(root).props.filters,city:'Cluj-Napoca'});
  root=render();
  assert.equal(mapRows(root).length,0,'A pending filter cannot reuse another city’s catalogue');
  manualQuery.hasNextPage=false;
  assert.equal(scrollTarget.current, null, 'A repeated tab press cannot scroll the retained hidden list');
  list.props.onEndReached();
  assert.equal(paginationCalls, 0, 'A retained list cannot fetch pages while Map is visible');
  toolbar(root).props.onViewChange('list'); root=render();
  list.props.onEndReached();
  assert.equal(paginationCalls, 1, 'The same stable pagination callback resumes for the visible list');
  toolbar(root).props.onChange({ ...toolbar(root).props.filters, city: 'Cluj-Napoca', date: 'Tonight' }); render();
  route.params = { home: { city: 'Bucuresti', kind: 'genre', genre: 'TECHNO', visit: 1 } };
  render(); root = render();
  assert.equal(toolbar(root).props.filters.city, 'Bucuresti');
  assert.equal(toolbar(root).props.filters.date, 'See all');
  assert.equal(byID(root, 'events-list').props.data[0]?.id, localEvent.id);
  assert.equal(byID(root, 'events-list').props.ref, ref, 'Shortcut results reuse the same native list');
  tabPress(); root = render();
  assert.equal(toolbar(root).props.filters.city, 'Cluj-Napoca');
  assert.equal(toolbar(root).props.filters.date, 'Tonight');
  ih.unmount(); assert.equal(interaction.props.activityRef.current,null);
  h.unmount();
});
