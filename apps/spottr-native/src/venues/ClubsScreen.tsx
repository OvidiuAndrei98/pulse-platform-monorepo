import { directory, places } from './location';
import * as Location from 'expo-location';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AppState,
  ActivityIndicator,
  KeyboardAvoidingView,
  useWindowDimensions,
  Platform,
  Pressable,
  View,
  ScrollView,
  Text,
  TextInput,
  Image,
  StyleSheet,
  type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused, usePreventRemove } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArrowLeft, ChevronRight, MapPin } from 'lucide-react-native';
import { VenueMap } from './VenueMap';
import { FlowBrand } from '../studio/FlowControls';
import Svg, { Path } from 'react-native-svg';
import { styleGlyph } from '@packages/app-core/maps/venueScene';
import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ClubFlow } from '@packages/app-core/venues/flow';
import type { Control, Transport } from '@packages/app-core/venues/domain';
import type { RootParamList } from '../navigation/types';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../usePreferences';

type Props = NativeStackScreenProps<RootParamList, 'Clubs'>;
const noEvents: never[] = [];
const noop = () => {};
function Pin({ pin }: { pin: Extract<Control, { kind: 'pin' }> }) {
  const { EventMap } = require('../map/EventMap') as typeof import('../map/EventMap');
  const [locating, setLocating] = useState(false);
  const [denied, setDenied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(0);
  useEffect(
    () => () => {
      pending.current++;
    },
    [],
  );
  const locate = async () => {
    const n = ++pending.current;
    setDenied(false);
    setLocating(true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Location.requestForegroundPermissionsAsync();
      if (!result.granted) throw Error();
      const { coords } = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(reject, 10000);
        }),
      ]);
      if (n === pending.current) pin.select?.({ latitude: coords.latitude, longitude: coords.longitude }, 17);
    } catch {
      if (n === pending.current) setDenied(true);
    } finally {
      clearTimeout(timer);
      if (n === pending.current) setLocating(false);
    }
  };
  return (
    <>
      <View style={{ height: pin.select ? 268 : 155, overflow: 'hidden', borderRadius: 22 }}>
        <EventMap
          key={attempt}
          onErrorChange={setFailed}
          center={pin.center}
          zoom={pin.zoom}
          attributionBottom={4}
          events={noEvents}
          location={null}
          selected={null}
          onViewport={pin.select ?? noop}
          onGroup={noop}
          onSelect={noop}
          onSelectedPoint={noop}
        />
        {!pin.select && <View style={[StyleSheet.absoluteFill, { bottom: 30 }]} />}
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: '50%', left: '50%', marginLeft: -17, marginTop: -34 }}
        >
          <MapPin size={34} color="white" fill="#ff0050" />
        </View>
      </View>
      {failed && (
        <Pressable
          accessibilityRole="button"
          style={s.chip}
          testID="venue-map-retry"
          onPress={() => setAttempt((n) => n + 1)}
        >
          <Text style={s.label}>
            {pin.ro ? 'Harta nu este disponibilă. Reîncearcă' : 'Map unavailable. Retry'}
          </Text>
        </Pressable>
      )}
      {pin.select && (
        <View style={s.chips}>
          <Pressable
            accessibilityRole="button"
            style={s.chip}
            accessibilityLabel={pin.ro ? 'Apropie' : 'Zoom in'}
            onPress={() => pin.select?.(pin.center, Math.min(20, pin.zoom + (pin.zoom < 14 ? 3 : 1)))}
          >
            <Text style={s.label}>+</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={s.chip}
            accessibilityLabel={pin.ro ? 'Depărtează' : 'Zoom out'}
            onPress={() => pin.select?.(pin.center, Math.max(3, pin.zoom - 1))}
          >
            <Text style={s.label}>−</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            style={s.chip}
            testID="venue-locate"
            disabled={locating}
            onPress={locate}
          >
            <Text style={s.label}>
              {locating ? '…' : pin.ro ? 'Folosește poziția mea' : 'Use my location'}
            </Text>
          </Pressable>
        </View>
      )}
      {denied && (
        <Text style={s.hint}>
          {pin.ro
            ? 'Poziția nu este disponibilă. Mută harta sub pin.'
            : 'Your location is unavailable. Move the map under the pin.'}
        </Text>
      )}
    </>
  );
}
function Range({ control: c }: { control: Extract<Control, { kind: 'range' }> }) {
  const width = useRef(1);
  const [preview, setPreview] = useState<number>();
  const fraction = ((preview ?? c.value) - c.min) / (c.max - c.min);
  const change = (x: number) => c.change(Number(Math.max(c.min, Math.min(c.max, x)).toFixed(2)));
  const value = (e: GestureResponderEvent) =>
    Math.min(
      c.max,
      Math.max(
        c.min,
        c.min + Math.round(((e.nativeEvent.locationX / width.current) * (c.max - c.min)) / c.step) * c.step,
      ),
    );
  const move = (e: GestureResponderEvent) => setPreview(value(e));
  return (
    <View style={s.row}>
      <Text style={[s.label, { flex: 1, fontSize: 13 }]}>{c.text}</Text>
      <View
        accessibilityLabel={c.text}
        accessibilityRole="adjustable"
        accessibilityValue={{ min: c.min, max: c.max, now: c.value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) =>
          change(c.value + (e.nativeEvent.actionName === 'increment' ? c.step : -c.step))
        }
        style={{ flex: 1.55, height: 44, justifyContent: 'center' }}
        onLayout={(e) => {
          width.current = e.nativeEvent.layout.width;
        }}
        onStartShouldSetResponder={() => true}
        onResponderGrant={move}
        onResponderMove={move}
        onResponderRelease={(e) => {
          setPreview(undefined);
          change(value(e));
        }}
        onResponderTerminate={() => setPreview(undefined)}
        onResponderTerminationRequest={() => false}
      >
        <View pointerEvents="none" style={{ height: 6, borderRadius: 4, backgroundColor: '#69696f' }}>
          <View
            style={{
              height: 6,
              borderRadius: 4,
              width: (fraction * 100 + '%') as import('react-native').DimensionValue,
              backgroundColor: '#ff0050',
            }}
          />
          <View
            style={{
              position: 'absolute',
              left: (fraction * 100 + '%') as import('react-native').DimensionValue,
              top: -6,
              marginLeft: -9,
              width: 18,
              height: 18,
              backgroundColor: '#ff0050',
              borderRadius: 9,
            }}
          />
        </View>
      </View>
      <Text style={[s.label, { fontVariant: ['tabular-nums'], textAlign: 'right', width: 42 }]}>
        {Number((preview ?? c.value).toFixed(2))}
      </Text>
    </View>
  );
}
export function Item({ item: c }: { item: Control }) {
  switch (c.kind) {
    case 'pin':
      return <Pin pin={c} />;
    case 'range':
      return <Range control={c} />;
    case 'heading':
      return (
        <Text accessibilityRole="header" style={s.heading}>
          {c.text}
        </Text>
      );
    case 'warning':
    case 'status':
    case 'hint':
      return (
        <Text
          testID={c.testID}
          accessibilityLiveRegion="polite"
          style={[s.hint, c.kind === 'warning' && s.danger, c.kind === 'status' && s.status]}
        >
          {c.text}
        </Text>
      );
    case 'preview':
      return <VenueMap key={c.preview.spec.version} spec={c.preview.spec} onAction={c.preview.onAction} />;
    case 'field':
      return (
        <View style={{ gap: 6 }}>
          <Text style={s.hint}>{c.text}</Text>
          <TextInput
            accessibilityLabel={c.text}
            testID={c.testID}
            placeholder={c.placeholder}
            placeholderTextColor="#97979f"
            selectionColor="#ff0050"
            style={s.field}
            value={c.value}
            onChangeText={c.change}
          />
        </View>
      );
    case 'chips':
      if (c.variant === 'styles')
        return (
          <View style={s.swatches}>
            {c.items.map(({ label, active, press }, i) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: active }}
                onPress={press}
                style={({ pressed }) => [s.swatch, active && s.highlight, pressed && s.pressed]}
              >
                <Svg width="100%" height={56} viewBox="0 0 120 62">
                  {styleGlyph(i).map((part, k) => (
                    <Path key={k} d={part.path} fill={part.fill} />
                  ))}
                </Svg>
                <Text
                  style={{
                    color: active ? '#fff' : '#d7d7de',
                    fontWeight: '600',
                    fontSize: 12,
                    textAlign: 'center',
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
        );
      if (c.variant === 'steps')
        return (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={{
              flexGrow: 1,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderColor: '#36363e',
            }}
          >
            {c.items.map(({ label, active, press }) => (
              <Pressable
                key={label}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={press}
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexGrow: 1,
                  paddingHorizontal: 6,
                  minHeight: 44,
                  borderBottomColor: active ? '#ff0050' : 'transparent',
                  borderBottomWidth: 2,
                }}
              >
                <Text
                  style={{
                    fontWeight: active ? '700' : '500',
                    fontSize: 13,
                    color: active ? 'white' : '#aaaab4',
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        );
      if (c.compact)
        return (
          <View
            style={{
              flexDirection: 'row',
              borderRadius: 24,
              backgroundColor: '#1c1c1e',
              padding: 3,
              flexWrap: 'wrap',
            }}
          >
            {c.items.map(({ label, active, press }) => (
              <Pressable
                key={label}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                style={[
                  s.chip,
                  { flexGrow: 1, paddingHorizontal: 5, backgroundColor: active ? '#d9003a' : 'transparent' },
                ]}
                onPress={press}
              >
                <Text style={[s.label, { fontSize: 12 }]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        );
      return (
        <View style={s.chips}>
          {c.items.map(({ label, active, press }, i) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: active }}
              key={i}
              style={[s.chip, active && s.action]}
              onPress={press}
            >
              {label.startsWith('#') ? (
                <View
                  style={{
                    backgroundColor: label,
                    width: 23,
                    height: 23,
                    borderRadius: 12,
                    borderColor: '#ffffff55',
                    borderWidth: 1,
                  }}
                />
              ) : (
                <Text style={s.label}>{label}</Text>
              )}
            </Pressable>
          ))}
        </View>
      );
    case 'row':
      if (c.toggle !== undefined)
        return (
          <Pressable
            onPress={c.press}
            accessibilityRole="switch"
            accessibilityState={{ checked: c.toggle }}
            accessibilityLabel={c.text}
            style={({ pressed }) => [s.row, { minHeight: 54, paddingVertical: 10 }, pressed && s.pressed]}
          >
            <Text style={[s.label, { flex: 1, fontSize: 14 }]}>{c.text}</Text>
            <View
              style={{
                width: 44,
                height: 26,
                borderRadius: 14,
                justifyContent: 'center',
                paddingHorizontal: 3,
                alignItems: c.toggle ? 'flex-end' : 'flex-start',
                backgroundColor: c.toggle ? '#ff0050' : '#484850',
              }}
            >
              <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: 'white' }} />
            </View>
          </Pressable>
        );
      return (
        <Pressable
          accessibilityRole="button"
          testID={c.testID}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          onPress={c.press}
        >
          {c.picture ? (
            <Image source={{ uri: c.picture }} style={{ width: 48, height: 48, borderRadius: 12 }} />
          ) : (
            <MapPin size={18} color="#ff2463" />
          )}
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={s.label}>{c.text}</Text>
            {!!c.note && <Text style={s.hint}>{c.note}</Text>}
          </View>
          <ChevronRight size={17} color="#9898a3" />
        </Pressable>
      );
    default:
      return (
        <Pressable
          accessibilityRole="button"
          testID={c.testID}
          style={({ pressed }) => [s.chip, c.kind === 'action' && s.action, pressed && s.pressed]}
          onPress={c.press}
        >
          <Text style={[s.label, c.kind === 'danger' && s.danger]}>{c.text}</Text>
        </Pressable>
      );
  }
}
export function ClubsScreen(props: Props) {
  const { user, ready } = useAuth('account');
  if (!ready || (!user && !props.route.params?.id)) return <Login {...props} ready={ready} />;
  return (
    <Content key={user?.id ?? 'public'} {...props} uid={user?.id ?? ''} admin={user?.role === 'admin'} />
  );
}
function Login({ navigation, ready }: Props & { ready: boolean }) {
  useEffect(() => {
    if (ready) navigation.replace('Auth', { returnClubs: true });
  }, [ready, navigation]);
  return <ActivityIndicator />;
}
function Content({ navigation, route, uid, admin }: Props & { uid: string; admin: boolean }) {
  const { language } = usePreferences('copy'),
    ro = language === 'ro',
    insets = useSafeAreaInsets();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null),
    focused = useIsFocused();
  const { user, controller } = useAuth('account');
  const organizer = user?.role === 'organizer' || admin;
  const cache = useQueryClient();
  const exiting = useRef(false);
  const flow = useMemo(() => {
    const commands: Transport = {
      directory,
      places,
      contact: organizer ? user?.email : undefined,
      public: (id) => accountApi('/venues/' + encodeURIComponent(id)),
      mine: () => accountApi('/users/me/venues'),
      reloadSession: () => controller.refresh(),
      space: (id, cursor, programCursor) =>
        accountApi(
          '/users/me/venues/' +
            id +
            '?' +
            new URLSearchParams({ cursor: cursor ?? '', programCursor: programCursor ?? '' }),
        ),
      reviews: () => navigation.navigate('Admin', { section: 'venues' }),
      change: (body, admin) =>
        accountApi(admin ? '/admin/venues' : '/users/me/venues', { method: 'POST', body }),
      uuid: randomUUID,
      drafts: {
        read: (key) => AsyncStorage.getItem(key),
        write: (key, value) =>
          value == null ? AsyncStorage.removeItem(key) : AsyncStorage.setItem(key, value),
      },
      invalidate: () => {
        void cache.invalidateQueries({
          predicate: (query) =>
            query.queryKey.includes('studio-clubs') ||
            ['events', 'event', 'home-events', 'local-home-events'].includes(String(query.queryKey[0])),
        });
      },
      leave: () => {
        exiting.current = true;
        if (navigation.canGoBack()) navigation.goBack();
        else navigation.navigate('Tabs', { screen: 'Profile', params: { screen: 'ProfileHome' } });
      },
      event: (id) => navigation.navigate('Event', { id, presentation: 'page' }),
      organize: (venue) => {
        void AsyncStorage.setItem('club-picker:' + uid, venue.id).then(() =>
          navigation.navigate('Dashboard', { section: 'new' }),
        );
      },
      remember: (id) => {
        void AsyncStorage.setItem('club:' + uid, id).catch(() => {});
      },
    };
    return new ClubFlow(commands, ro, uid, admin, (work, ms) => setTimeout(work, ms), organizer);
  }, [uid, ro, admin, navigation, organizer, user?.email, controller, cache]);
  useSyncExternalStore(flow.subscribe, flow.snapshot, flow.snapshot);
  useEffect(() => {
    let active = true;
    exiting.current = false;
    const { workspace, tool, inbox, object } = route.params ?? {};
    const preferred =
      tool || route.params?.from === 'studio'
        ? Promise.resolve(workspace)
        : AsyncStorage.getItem('club:' + uid);
    void preferred
      .catch(() => null)
      .then((id) => {
        if (active) flow.start(route.params?.id, id ?? '', tool, inbox === '1', object);
      });
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && navigation.isFocused()) flow.resume();
      else if (state !== 'active') flow.checkpoint();
    });
    return () => {
      active = false;
      flow.stop();
      listener.remove();
    };
  }, [
    flow,
    uid,
    route.params?.id,
    route.params?.workspace,
    route.params?.tool,
    route.params?.from,
    route.params?.inbox,
    route.params?.object,
    navigation,
  ]);
  const blurred = useRef(false);
  useEffect(() => {
    if (focused && blurred.current) flow.resume();
    if (!focused) flow.checkpoint();
    blurred.current = !focused;
  }, [focused, flow]);
  const key = flow.key;
  const offsets = useRef(new Map<string, number>());
  useEffect(() => {
    scroll.current?.scrollTo({ y: offsets.current.get(key) ?? 0, animated: false });
  }, [key]);
  // Signal the native stack before a swipe starts. Consume only a single
  // internal step, forwarding sign-out, resets and explicit route exits.
  usePreventRemove(focused && flow.interceptBack, ({ data }) => {
    if (
      !exiting.current &&
      navigation.isFocused() &&
      flow.interceptBack &&
      (data.action.type === 'POP' || data.action.type === 'GO_BACK')
    ) {
      flow.back();
      return;
    }
    navigation.dispatch(data.action);
  });
  const controls = flow.controls();
  const preview = controls.find((c) => c.kind === 'preview');
  const footer = flow.footer;
  const windowSize = useWindowDimensions();
  const [available, setAvailable] = useState(0);
  const width = available || windowSize.width;
  const wide =
    !!preview &&
    (width - insets.left - insets.right >= 840 ||
      (width - insets.left - insets.right >= 660 && windowSize.height < 510));
  const panelWidth = Math.min(380, Math.max(width < 820 ? 300 : 348, Math.round(width * 0.3)));
  const [sheet, setSheet] = useState(1);
  const dragStart = useRef(0);
  const focus = preview?.preview.spec;
  const steps = controls.find((c) => c.kind === 'chips' && c.variant === 'steps');
  const label = steps?.kind === 'chips' ? steps.items.find((item) => item.active)?.label : undefined;
  useEffect(() => {
    if (label) scroll.current?.scrollTo({ y: 0, animated: false });
  }, [label, focus?.roomId, focus?.mode, focus?.objectIds?.join(','), focus?.zone]);
  const full = preview?.kind === 'preview' && preview.preview.spec.expanded;
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      onLayout={(e) => setAvailable(e.nativeEvent.layout.width)}
      style={{
        flex: 1,
        backgroundColor: preview ? '#09090b' : '#000',
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <View
        style={[
          s.shell,
          preview && {
            maxWidth: 1680,
            paddingHorizontal: wide ? Math.min(36, Math.round(width * 0.023)) : 14,
            paddingBottom: wide ? Math.max(20, insets.bottom) : 0,
          },
        ]}
      >
        <View style={[s.header, preview && { paddingVertical: wide ? 20 : 10 }]}>
          {wide && width > 1040 && (
            <View style={{ width: 142, alignItems: 'flex-start' }}>
              <FlowBrand large />
            </View>
          )}
          <Pressable
            accessibilityLabel={ro ? 'Înapoi' : 'Back'}
            accessibilityRole="button"
            style={s.chip}
            onPress={flow.back}
          >
            <ArrowLeft size={20} color="white" />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[s.title, { flex: undefined }, preview && { fontSize: wide ? 26 : 21 }]}
            >
              {flow.title}
            </Text>
            {wide && flow.page === 'design' && (
              <Text style={[s.hint, { fontSize: 13 }]}>{ro ? 'Editor 3D' : '3D studio'}</Text>
            )}
          </View>
          {flow.saveStatus ? (
            <Text accessibilityLiveRegion="polite" style={[s.hint, { fontSize: 13 }]}>
              {flow.saveStatus}
            </Text>
          ) : (
            flow.busy && <ActivityIndicator color="#ff0050" />
          )}
        </View>
        <View
          style={{
            flex: 1,
            minHeight: 0,
            flexDirection: wide ? 'row' : 'column',
            gap: preview ? (wide ? 22 : 8) : 0,
          }}
        >
          {preview && (
            <View
              testID="club-map-area"
              style={[
                { minWidth: 0, borderRadius: 24, overflow: 'hidden', backgroundColor: '#1c1c1e' },
                full || wide ? { flex: 1 } : { height: sheet === 0 ? '79%' : sheet === 2 ? '22%' : '55%' },
                full && !wide && { marginBottom: insets.bottom },
              ]}
            >
              <Item item={preview} />
            </View>
          )}
          <View
            testID="club-editor-panel"
            style={[
              wide
                ? {
                    width: panelWidth,
                    paddingHorizontal: 16,
                    paddingTop: 6,
                    backgroundColor: '#121216',
                    borderRadius: 24,
                  }
                : { flex: 1 },
              full && { display: 'none' },
            ]}
          >
            {preview && !wide && !full && (
              <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={ro ? 'Înălțimea panoului' : 'Panel height'}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) =>
                  setSheet((n) =>
                    Math.max(0, Math.min(2, n + (e.nativeEvent.actionName === 'increment' ? 1 : -1))),
                  )
                }
                onStartShouldSetResponder={() => true}
                onResponderGrant={(e) => {
                  dragStart.current = e.nativeEvent.pageY;
                }}
                onResponderRelease={(e) => {
                  const dy = dragStart.current - e.nativeEvent.pageY;
                  setSheet((n) =>
                    Math.abs(dy) < 18 ? (n + 1) % 3 : Math.max(0, Math.min(2, n + Math.sign(dy))),
                  );
                }}
                style={{ height: 24, justifyContent: 'center', alignItems: 'center' }}
              >
                <View style={{ width: 42, height: 5, borderRadius: 4, backgroundColor: '#69696f' }} />
              </View>
            )}
            {steps && (
              <View style={{ paddingBottom: 12 }}>
                <Item item={steps} />
              </View>
            )}
            <ScrollView
              ref={scroll}
              showsVerticalScrollIndicator={!preview || Platform.OS !== 'web'}
              scrollEventThrottle={64}
              onScroll={(e) => offsets.current.set(key, Math.max(0, e.nativeEvent.contentOffset.y))}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ gap: 11, paddingBottom: preview ? 16 : insets.bottom + 40 }}
            >
              {controls
                .filter((c) => c.kind !== 'preview' && c !== steps)
                .map((c, i) => (
                  <Item item={c} key={key + (c.testID ?? c.kind + i)} />
                ))}
            </ScrollView>
            {footer && (
              <View style={{ paddingTop: 10, paddingBottom: wide ? 16 : Math.max(12, insets.bottom) }}>
                <Item item={footer} />
              </View>
            )}
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 84,
    alignItems: 'center',
    backgroundColor: '#1c1c20',
    borderRadius: 16,
    borderCurve: 'continuous',
    paddingTop: 5,
    paddingBottom: 12,
    borderWidth: 1,
    borderColor: '#29292e',
  },
  highlight: { backgroundColor: '#33131f', borderColor: '#ff0050' },
  shell: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  title: { fontSize: 25, fontWeight: '700', letterSpacing: -0.6, color: 'white', flex: 1 },
  heading: { fontSize: 18, fontWeight: '600', color: 'white', marginTop: 14 },
  label: { fontSize: 15, fontWeight: '600', color: 'white' },
  hint: { fontSize: 14, lineHeight: 20, color: '#b1b1ba' },
  field: {
    fontSize: 16,
    color: 'white',
    minHeight: 50,
    paddingHorizontal: 15,
    paddingVertical: 12,
    backgroundColor: '#1c1c1e',
    borderRadius: 16,
    borderCurve: 'continuous',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    minHeight: 62,
    padding: 15,
    borderRadius: 20,
    borderCurve: 'continuous',
    backgroundColor: '#1c1c1e',
  },
  chip: {
    minWidth: 44,
    minHeight: 46,
    padding: 12,
    borderRadius: 25,
    borderCurve: 'continuous',
    backgroundColor: '#242428',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chips: { flexWrap: 'wrap', flexDirection: 'row', gap: 7 },
  danger: { color: '#ff648a' },
  status: { color: '#54ddba' },
  action: { backgroundColor: '#d9003a' },
  pressed: { opacity: 0.7 },
});

export function LocationControls({ items }: { items: Control[] }) {
  return (
    <View style={{ gap: 10 }}>
      {items.map((item, i) => (
        <Item item={item} key={item.testID ?? item.kind + i} />
      ))}
    </View>
  );
}
