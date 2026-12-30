import { VenuePicker } from '@packages/app-core/venues/picker';
import type { LocationPatch } from '@packages/app-core/venues/domain';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AppState,
  ActivityIndicator,
  KeyboardAvoidingView,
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
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArrowLeft, ChevronRight, MapPin } from 'lucide-react-native';
import Svg, { G, Polygon, Circle, Text as Caption } from 'react-native-svg';
import { randomUUID } from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ClubFlow } from '@packages/app-core/venues/flow';
import type { Control, Transport } from '@packages/app-core/venues/domain';
import { dragPreview, projection, type Preview } from '@packages/app-core/venues/preview';
import type { RootParamList } from '../navigation/types';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../usePreferences';

type Props = NativeStackScreenProps<RootParamList, 'Clubs'>;
function Model({ preview }: { preview: Preview }) {
  const start = useRef<{ x: number; y: number } | null>(null),
    [width, setWidth] = useState(320);
  const [temp, set] = useState(preview.design);
  useEffect(() => set(preview.design), [preview.design]);
  const p = projection({ ...preview, design: temp });
  const pos = (e: GestureResponderEvent) => ({
    x: (e.nativeEvent.locationX * 320) / width,
    y: (e.nativeEvent.locationY * 320) / width,
  });
  return (
    <View
      style={{
        aspectRatio: 320 / 212,
        width: '100%',
        backgroundColor: '#15151a',
        overflow: 'hidden',
        borderRadius: 24,
        borderCurve: 'continuous',
      }}
      onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
      onStartShouldSetResponder={() => preview.plan}
      onResponderGrant={(e) => {
        start.current = pos(e);
      }}
      onResponderMove={(e) => {
        if (start.current) set(dragPreview(preview, start.current, pos(e)));
      }}
      onResponderTerminationRequest={() => false}
      onResponderTerminate={() => {
        start.current = null;
        set(preview.design);
      }}
      onResponderRelease={(e) => {
        if (start.current) preview.commit?.(dragPreview(preview, start.current, pos(e)));
        start.current = null;
      }}
    >
      <Svg pointerEvents="none" width="100%" height="100%" viewBox="0 0 320 212">
        {p.faces.map((face, i) => (
          <G key={i}>
            <Polygon points={face.points} fill={face.fill} />
            <Polygon
              points={face.points}
              fill="black"
              opacity={face.shade}
              stroke="#ffffff"
              strokeWidth=".5"
            />
          </G>
        ))}
        {p.vertices.map((pt, i) => (
          <Circle key={i} cx={pt.x} cy={pt.y} r={5} fill="white" />
        ))}
        {p.door && <Circle cx={p.door.x} cy={p.door.y} r={5} fill="#ff0050" stroke="white" />}
        {p.sign && (
          <Caption x={p.sign.x} y={p.sign.y} fill="white" textAnchor="middle" fontSize="10">
            {temp.sign}
          </Caption>
        )}
      </Svg>
    </View>
  );
}
function Pin({ pin }: { pin: Extract<Control, { kind: 'pin' }> }) {
  const [view, setView] = useState<{ center: typeof pin.center; zoom: number }>();
  if (!view)
    return (
      <Pressable
        accessibilityRole="button"
        style={s.chip}
        onPress={() => setView({ center: pin.center, zoom: pin.zoom })}
      >
        <Text style={s.label}>{pin.ro ? 'Alege pe hartă' : 'Choose on map'}</Text>
      </Pressable>
    );
  const { EventMap } = require('../map/EventMap') as typeof import('../map/EventMap');
  return (
    <>
      <View style={{ height: 268, overflow: 'hidden', borderRadius: 22 }}>
        <EventMap
          {...view}
          attributionBottom={4}
          events={[]}
          location={null}
          selected={null}
          onViewport={(center, zoom) => setView({ center, zoom })}
          onGroup={() => {}}
          onSelect={() => {}}
          onSelectedPoint={() => {}}
        />
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: '50%', left: '50%', marginLeft: -17, marginTop: -34 }}
        >
          <MapPin size={34} color="white" fill="#ff0050" />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={view.zoom < 14}
        style={[s.chip, view.zoom >= 14 && s.action]}
        onPress={() => {
          pin.select(view.center.latitude, view.center.longitude);
          setView(undefined);
        }}
      >
        <Text style={s.label}>
          {view.zoom < 14
            ? pin.ro
              ? 'Apropie harta pentru precizie'
              : 'Zoom in for precision'
            : pin.ro
              ? 'Fixează pinul aici'
              : 'Set pin here'}
        </Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={s.chip} onPress={() => setView(undefined)}>
        <Text style={s.label}>{pin.ro ? 'Închide harta' : 'Close map'}</Text>
      </Pressable>
    </>
  );
}
function Range({ control: c }: { control: Extract<Control, { kind: 'range' }> }) {
  const width = useRef(1);
  const fraction = (c.value - c.min) / (c.max - c.min);
  const change = (x: number) => c.change(Number(Math.max(c.min, Math.min(c.max, x)).toFixed(2)));
  const move = (e: GestureResponderEvent) =>
    change(
      c.min + Math.round(((e.nativeEvent.locationX / width.current) * (c.max - c.min)) / c.step) * c.step,
    );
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
        {Number(c.value.toFixed(2))}
      </Text>
    </View>
  );
}
function Item({ item: c }: { item: Control }) {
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
        <Text style={[s.hint, c.kind === 'warning' && s.danger, c.kind === 'status' && s.status]}>
          {c.text}
        </Text>
      );
    case 'preview':
      return <Model preview={c.preview} />;
    case 'field':
      return (
        <View style={{ gap: 6 }}>
          <Text style={s.hint}>{c.text}</Text>
          <TextInput
            accessibilityLabel={c.text}
            placeholderTextColor="#97979f"
            selectionColor="#ff0050"
            style={s.field}
            value={c.value}
            onChangeText={c.change}
          />
        </View>
      );
    case 'chips':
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
      return (
        <Pressable
          accessibilityRole="button"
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
    if (ready) navigation.replace('Auth', { clubIntent: Date.now() });
  }, [ready, navigation]);
  return <ActivityIndicator />;
}
function Content({ navigation, route, uid, admin }: Props & { uid: string; admin: boolean }) {
  const { language } = usePreferences('copy'),
    ro = language === 'ro',
    insets = useSafeAreaInsets();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null),
    focused = useIsFocused();
  const flow = useMemo(() => {
    const commands: Transport = {
      directory: (q, cursor) => accountApi('/venues?' + new URLSearchParams({ q, cursor: cursor ?? '' })),
      public: (id) => accountApi('/venues/' + encodeURIComponent(id)),
      mine: () => accountApi('/users/me/venues'),
      space: (id, cursor) => accountApi('/users/me/venues/' + id + '?cursor=' + (cursor ?? '')),
      queue: (status, city, cursor) =>
        accountApi('/admin/venues?' + new URLSearchParams({ status, city, cursor: cursor ?? '' })),
      change: (body, admin) =>
        accountApi(admin ? '/admin/venues' : '/users/me/venues', { method: 'POST', body }),
      uuid: randomUUID,
      leave: () =>
        navigation.canGoBack()
          ? navigation.goBack()
          : navigation.navigate('Tabs', { screen: 'Profile', params: { screen: 'ProfileHome' } }),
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
    return new ClubFlow(commands, ro, uid, admin, (work, ms) => setTimeout(work, ms));
  }, [uid, ro, admin, navigation]);
  useSyncExternalStore(flow.subscribe, flow.snapshot, flow.snapshot);
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem('club:' + uid)
      .catch(() => null)
      .then((id) => {
        if (active) flow.start(route.params?.id, id ?? '');
      });
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && navigation.isFocused()) flow.resume();
    });
    return () => {
      active = false;
      flow.stop();
      listener.remove();
    };
  }, [flow, uid, route.params?.id, navigation]);
  const blurred = useRef(false);
  useEffect(() => {
    if (focused && blurred.current) flow.resume();
    blurred.current = !focused;
  }, [focused, flow]);
  const key = flow.key;
  const offsets = useRef(new Map<string, number>());
  useEffect(() => {
    scroll.current?.scrollTo({ y: offsets.current.get(key) ?? 0, animated: false });
  }, [key]);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (flow.key.includes('/') && ['GO_BACK', 'POP'].includes(e.data.action.type)) {
          e.preventDefault();
          flow.back();
        }
      }),
    [navigation, flow],
  );
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: '#000', paddingTop: insets.top }}
    >
      <View style={s.shell}>
        <View style={s.header}>
          <Pressable
            accessibilityLabel={ro ? 'Înapoi' : 'Back'}
            accessibilityRole="button"
            style={s.chip}
            onPress={flow.back}
          >
            <ArrowLeft size={20} color="white" />
          </Pressable>
          <Text accessibilityRole="header" style={s.title}>
            {flow.title}
          </Text>
          {flow.busy && <ActivityIndicator color="#ff0050" />}
        </View>
        <ScrollView
          ref={scroll}
          scrollEventThrottle={64}
          onScroll={(e) => offsets.current.set(key, Math.max(0, e.nativeEvent.contentOffset.y))}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ gap: 11, paddingBottom: insets.bottom + 40 }}
        >
          {flow.controls().map((c, i) => (
            <Item item={c} key={key + c.kind + i} />
          ))}
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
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

export function ClubPicker({ choose }: { choose: (patch: LocationPatch) => void }) {
  const { language } = usePreferences('copy'),
    { user } = useAuth('account');
  const [, render] = useState(0),
    uid = user?.id;
  const picker = useMemo(
    () =>
      new VenuePicker(
        (q, cursor) => accountApi('/venues?' + new URLSearchParams({ q, cursor: cursor ?? '' })),
        () => render((n) => n + 1),
        (f, ms) => setTimeout(f, ms),
      ),
    [uid],
  );
  useEffect(() => {
    let active = true;
    const key = 'club-picker:' + uid;
    void AsyncStorage.getItem(key)
      .catch(() => null)
      .then((id) => {
        if (active) {
          picker.start(id ?? undefined);
          if (id) void AsyncStorage.removeItem(key);
        }
      });
    return () => {
      active = false;
      picker.dispose();
    };
  }, [picker, uid]);
  return (
    <>
      {picker.controls(language === 'ro', choose).map((item, i) => (
        <Item item={item} key={item.kind + i} />
      ))}
    </>
  );
}
