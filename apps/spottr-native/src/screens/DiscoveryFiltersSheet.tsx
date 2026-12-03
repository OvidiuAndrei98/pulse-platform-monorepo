import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewStyle } from 'react-native';
import { CalendarDays, Check, ChevronDown, MapPin, X } from 'lucide-react-native';
import Animated, { LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { cityCenters, eventCities } from '@packages/app-core/events/constants';
import {
  atmospheres, commitDiscoveryFilters, dateFilterLabels, eventTypes, filterOptionLabel, maximumDistance,
  otherMusic, primaryMusic, resetDiscoveryFilters, settings, setDiscoverySetting, toggleDiscoveryOption, validDiscoveryDate,
} from '@packages/app-core/events/discoveryFilters';
import type { EventFilters } from '@packages/app-core/events/types';
import { isIPhoneBrowser } from '@packages/app-core/events/map/carouselGestures';
import { continuousCornerPath } from '@packages/app-core/navigation/continuousCornerPath';
import { usePreferences } from '../usePreferences';
import { ActionButton } from '../ui/ActionButton';
import { AppSheet } from '../ui/AppSheet';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { DiscoveryCalendar } from './DiscoveryCalendar';

type Props = {
  value: EventFilters;
  onApply: (value: EventFilters) => void;
  onDismiss: () => void;
  gpsReady: boolean;
  showCities: boolean;
};

const webIPhone = Platform.OS === 'web' && typeof navigator !== 'undefined' && isIPhoneBrowser(navigator.userAgent);
const surfaceWidth = 520;
const sectionTransition = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);

export function DiscoveryFiltersSheet({ value, onApply, onDismiss, gpsReady, showCities }: Props) {
  const { copy, language } = usePreferences('copy');
  const safe = useSafeAreaInsets();
  const viewport = useWindowDimensions();
  const gutter = viewport.width < 375 ? 16 : 22;
  const [draft, setDraft] = useState(value);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState(false);
  const [dates, setDates] = useState(false);
  const [location, setLocation] = useState(showCities);
  const [genres, setGenres] = useState(false);
  const [types, setTypes] = useState(false);
  const [more, setMore] = useState(false);
  const datesId = useId();
  const committing = useRef(false);
  const dismiss = () => setClosing(true);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setClosing(true);
      }
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, []);

  const change = (next: EventFilters) => { setDraft(next); setError(false); };
  const apply = () => {
    if (committing.current || closing) return;
    if (!validDiscoveryDate(draft)) {
      setDates(true);
      setError(true);
      return;
    }
    committing.current = true;
    const next = commitDiscoveryFilters(draft, value);
    if (next !== value) onApply(next);
    dismiss();
  };
  const gps = !draft.city && gpsReady && draft.distance > 0;
  const place = draft.city || copy(gps ? 'filters.currentLocation' : 'filters.allCities');
  const distanceReady = Boolean(cityCenters[draft.city]) || gps;
  const hiddenCount = otherMusic.filter(value => draft.categories.includes(value)).length;
  const selectedTypes = eventTypes.filter(value => draft.categories.includes(value));
  const selectCount = draft.vibes.length;
  const caption = (values: string[]) => values.length <= 1
    ? values.map(value => copy(filterOptionLabel(value))).join('') || copy('filters.any')
    : copy('filters.selected', { count: values.length });
  const dateLabel = draft.date === 'Custom' && draft.dateFrom
    ? [draft.dateFrom, draft.dateTo === draft.dateFrom ? undefined : draft.dateTo].filter(Boolean)
      .map(day => new Intl.DateTimeFormat(language === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
        .format(new Date(day + 'T12:00:00Z'))).join(' – ')
    : draft.date === 'Tomorrow' || draft.date === 'Next week' ? copy(dateFilterLabels[draft.date]) : '';
  const preset = (date: keyof typeof dateFilterLabels) => {
    change({ ...draft, date, dateFrom: undefined, dateTo: undefined });
    setDates(false);
  };
  const options = (values: readonly string[], key: 'categories' | 'vibes') => values.map(value =>
    <Chip key={value} label={copy(filterOptionLabel(value))} active={draft[key].includes(value)}
      onPress={() => change({ ...draft, [key]: toggleDiscoveryOption(draft[key], value) })} />,
  );
  const height = Math.min(760, Math.max(Math.min(600, viewport.height - safe.top - 8), viewport.height * .76));
  const visibleHeight = Math.min(height, viewport.height - safe.top - 8);
  const surface = useMemo<ViewStyle>(() => ({
    backgroundColor: '#111113',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    ...(Platform.OS === 'ios' && !Platform.isPad ? { borderCurve: 'continuous' } : {}),
    ...(webIPhone ? { clipPath: `path("${continuousCornerPath(Math.min(surfaceWidth, viewport.width), visibleHeight + 30, 30)}")` } : {}),
  }), [viewport.width, visibleHeight]);

  return <AppSheet open closing={closing} onClose={onDismiss} onRequestClose={dismiss} contentSized horizontalContent
    maxSurfaceWidth={surfaceWidth} height={height / viewport.height} surfaceStyle={surface}
    testID="discovery-filters-sheet" label={copy('filters.title')}
    footer={<View style={[s.footer, { paddingHorizontal: gutter, paddingBottom: Math.max(safe.bottom, 14) }]}>
      {error && <Text accessibilityRole="alert" style={s.error}>{copy('filters.chooseRangeEnd')}</Text>}
      <ActionButton title={copy('filters.showEvents')} testID="apply-filters" style={{ minHeight: 52 }} onPress={apply} />
    </View>}>
    <View style={[s.header, { paddingHorizontal: gutter }]}>
      <Text accessibilityRole="header" style={s.title}>{copy('filters.title')}</Text>
      <Pressable accessibilityRole="button" onPress={() => { change(resetDiscoveryFilters(value)); setDates(false); setLocation(false); }} style={s.reset}>
        <Text style={s.muted}>{copy('common.reset')}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={copy('common.close')} testID="filters-close" onPress={dismiss} style={s.close}>
        <X size={19} color={colors.text} />
      </Pressable>
    </View>
    <AppSheetScrollView enableFooterMarginAdjustment={false} keyboardShouldPersistTaps="handled" bounces={false}
      contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 12 }} testID="filters-scroll">
      <Animated.View style={s.section} layout={sectionTransition}>
        <Text style={[s.heading, { marginBottom: 8 }]}>{copy('filters.when')}</Text>
        <View style={s.chips}>{(['See all', 'Tonight', 'This weekend'] as const).map(date =>
          <Chip key={date} active={draft.date === date} label={copy(dateFilterLabels[date])} onPress={() => preset(date)} />,
        )}</View>
        <Row label={copy('filters.chooseDatesAction')} value={dateLabel} start={<CalendarDays size={16} color={muted} />}
          expanded={dates} controls={datesId} testID="filters-calendar-toggle" onPress={() => setDates(value => !value)} />
        <View nativeID={datesId} style={dates ? s.extra : { display: 'none' }}>{dates && <>
          <View style={s.chips}>{(['Tomorrow', 'Next week'] as const).map(date =>
            <Chip key={date} active={draft.date === date} label={copy(dateFilterLabels[date])} onPress={() => preset(date)} />,
          )}</View>
          <DiscoveryCalendar from={draft.dateFrom} to={draft.dateTo} onChange={(dateFrom, dateTo) =>
            change({ ...draft, date: dateFrom ? 'Custom' : 'See all', dateFrom, dateTo })} />
        </>}</View>
      </Animated.View>
      <Animated.View style={s.section} layout={sectionTransition}>
        <Row heading label={copy('filters.location')} value={place} start={<MapPin size={17} color={muted} />}
          expanded={location} testID="discovery-city-field" onPress={() => setLocation(value => !value)} />
        {location && <View style={s.chips} testID="discovery-city-field-options">
          <Chip active={!draft.city && !gps} label={copy('filters.allCities')}
            onPress={() => { change({ ...draft, city: '', distance: 0 }); setLocation(false); }} />
          {gps && <Chip active label={copy('filters.currentLocation')} onPress={() => setLocation(false)} />}
          <CityChoices city={draft.city} onChoose={city => { change({ ...draft, city }); setLocation(false); }} />
        </View>}
        {distanceReady && <View style={s.extra}>
          <View style={s.summary}>
            <Text style={[s.muted, { flexShrink: 1 }]}>{copy(gps ? 'filters.currentDistance' : 'filters.cityDistance')}</Text>
            <Text style={s.choice}>{draft.distance ? copy('filters.distanceValue', { distance: draft.distance }) : copy('filters.anyDistance')}</Text>
          </View>
          <DistanceSlider value={draft.distance} onChange={distance => change({ ...draft, distance })} />
        </View>}
      </Animated.View>
      <Animated.View style={s.section} layout={sectionTransition}>
        <View style={s.summary}>
          <Text style={s.heading}>{copy('filters.music')}</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: genres }} aria-expanded={genres} onPress={() => setGenres(value => !value)} style={s.moreLink}>
            <Text style={[s.muted, { textAlign: 'right' }]}>{copy('filters.allGenres')}{hiddenCount > 0 ? ` · ${copy('filters.selected', { count: hiddenCount })}` : ''}</Text>
          </Pressable>
        </View>
        <View style={s.chips}>{options(primaryMusic, 'categories')}</View>
        {genres && <View style={[s.chips, { marginTop: 8 }]}>{options(otherMusic, 'categories')}</View>}
      </Animated.View>
      <Animated.View style={s.section} layout={sectionTransition}>
        <Row heading label={copy('filters.eventType')} value={caption(selectedTypes)} expanded={types} onPress={() => setTypes(value => !value)} />
        {types && <View style={s.chips}>{options(eventTypes, 'categories')}</View>}
      </Animated.View>
      <Animated.View style={s.section} layout={sectionTransition}>
        <Row heading label={copy('filters.moreFilters')} value={selectCount ? copy('filters.selected', { count: selectCount }) : copy('filters.any')}
          expanded={more} onPress={() => setMore(value => !value)} />
        {more && <View style={s.extra}>
          <Text style={s.muted}>{copy('filters.atmosphere')}</Text>
          <View style={s.chips}>{options(atmospheres, 'vibes')}</View>
          <Text style={s.muted}>{copy('filters.setting')}</Text>
          <View style={s.chips}>
            <Chip active={!settings.some(value => draft.vibes.includes(value))} label={copy('filters.any')} onPress={() => change(setDiscoverySetting(draft, ''))} />
            {settings.map(value => <Chip key={value} active={draft.vibes.includes(value)} label={copy(filterOptionLabel(value))}
              onPress={() => change(setDiscoverySetting(draft, value))} />)}
          </View>
        </View>}
      </Animated.View>
    </AppSheetScrollView>
  </AppSheet>;
}

function Row({ label, value, expanded, onPress, heading, start, testID, controls }: {
  label: string; value: string; expanded: boolean; onPress: () => void; heading?: boolean; start?: React.ReactNode; testID?: string; controls?: string;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{ expanded }} aria-expanded={expanded} aria-controls={controls} testID={testID} style={s.row} onPress={onPress}>
    {start}<Text style={[heading ? s.heading : s.choice, { flex: 1 }]}>{label}</Text>
    {value ? <Text style={[s.muted, { maxWidth: '54%', textAlign: 'right' }]}>{value}</Text> : null}
    <ChevronDown size={16} color={muted} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
  </Pressable>;
}

function Chip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active }} aria-pressed={active}
    style={[s.chip, active && s.selected]} onPress={onPress}>
    <View style={{ width: 12 }}>{active && <Check size={12} color="#ff527e" />}</View>
    <Text style={s.choice}>{label}</Text>
  </Pressable>;
}

export function CityChoices({ city, onChoose }: { city: string | null; onChoose: (city: string) => void }) {
  return <>{eventCities.map(value => <Chip key={value} active={city === value} label={value} onPress={() => onChoose(value)} />)}</>;
}

function DistanceSlider({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const { copy } = usePreferences('copy');
  const [width, setWidth] = useState(1);
  const position = value / maximumDistance;
  const assign = (next: number) => onChange(Math.max(0, Math.min(maximumDistance, next)));
  const update = (x: number) => assign(Math.round(x / width * maximumDistance));
  return <View testID="filter-distance" style={s.slider} onLayout={event => setWidth(event.nativeEvent.layout.width)}
    accessibilityRole="adjustable" accessibilityLabel={copy('filters.distance')}
    tabIndex={Platform.OS === 'web' ? 0 : undefined}
    accessibilityValue={{ min: 0, max: maximumDistance, now: value, text: value ? copy('filters.distanceValue', { distance: value }) : copy('filters.anyDistance') }}
    accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={event =>
      assign(value + (event.nativeEvent.actionName === 'increment' ? 1 : -1))}
    onKeyDown={Platform.OS === 'web' ? event => {
      const { key } = event as unknown as KeyboardEvent;
      if (key === 'ArrowLeft' || key === 'ArrowDown') assign(value - 1);
      else if (key === 'ArrowRight' || key === 'ArrowUp') assign(value + 1);
      else if (key === 'Home') assign(0);
      else if (key === 'End') assign(maximumDistance);
      else return;
      event.preventDefault();
    } : undefined}
    onStartShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
    onResponderGrant={event => update(event.nativeEvent.locationX)} onResponderMove={event => update(event.nativeEvent.locationX)}>
    <View pointerEvents="none" style={s.track}>
      <View style={[s.fill, { width: `${position * 100}%` }]} />
    </View>
    <View pointerEvents="none" style={[s.thumb, { left: Math.max(0, position * (width - 16)) }]} />
  </View>;
}

const muted = '#aaa7b0';
const divider = '#ffffff14';
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingBottom: 4 },
  title: { flex: 1, color: '#f6f5f7', fontSize: 25, fontWeight: '600' },
  reset: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 5 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#232326', alignItems: 'center', justifyContent: 'center' },
  section: { paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: divider },
  heading: { color: '#f6f5f7', fontSize: 16, fontWeight: '600' },
  choice: { color: '#f6f5f7', fontSize: 14, flexShrink: 1 },
  muted: { color: muted, fontSize: 13 },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 42, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: 'transparent', backgroundColor: '#202023' },
  selected: { borderColor: '#ff004a66', backgroundColor: '#ff004a24' },
  moreLink: { minHeight: 36, justifyContent: 'center', flexShrink: 1 },
  extra: { gap: 8, paddingTop: 4 },
  slider: { height: 32, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: '#ffffff30', overflow: 'hidden' },
  fill: { height: 4, backgroundColor: colors.accent },
  thumb: { position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: colors.accent },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: divider, paddingTop: 12, gap: 8 },
  error: { color: colors.danger, fontSize: 14 },
});
