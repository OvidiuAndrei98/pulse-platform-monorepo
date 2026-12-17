import React, { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, VirtualizedList, Platform, Pressable, StyleSheet, View, useWindowDimensions, type ViewProps, type ViewInstance, type VirtualizedListInstance } from 'react-native';
import Animated, { runOnJS, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { CalendarDays, ChevronLeft, RotateCcw } from 'lucide-react-native';
import type { EventFilters } from '@packages/app-core/events/types';
import { productToday, shiftCalendarDay } from '@packages/app-core/events/discoveryFilters';
import {
  DATE_RIBBON_CONTEXT_DAYS, DATE_RIBBON_DAY_WIDTH as STEP, DATE_RIBBON_OPEN_SPRING, DATE_RIBBON_CLOSE_SPRING,
  dateRibbonCalendar, dateRibbonDayAt, dateRibbonDayIndex, dateRibbonEventRanges, dateRibbonIndex, dateRibbonPresentation,
  dateRibbonSelection, withRibbonDay, withoutRibbonDay, type DateRibbonCalendar, type DateRibbonSource,
} from '@packages/app-core/events/dateRibbon';
import { getDiscoveryCalendarRange } from '@packages/app-core/events/dateFilters';
import { useHomeEvents } from '../data/queries';
import { usePreferences } from '../usePreferences';
import { GlassSurface, supportsLiquidGlass } from '../ui/GlassSurface';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { DateRibbonMask } from './DateRibbonMask';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
import type { DiscoveryControlPose } from './discoveryControlsMotion';
import { MorphVisibility } from './MorphVisibility';
import { useDateRibbonSound } from './useDateRibbonSound';
import { useDateRibbonHaptics } from './useDateRibbonHaptics';
import { DateRibbonHaptics, hasNativeDateRibbonHaptics } from './DateRibbonHaptics';

const AnimatedGlassSurface = Animated.createAnimatedComponent(GlassSurface);
const calendarItemCount = (calendar: DateRibbonCalendar) => calendar.count;
type RibbonKeyEvent = Parameters<NonNullable<ViewProps['onKeyDown']>>[0];

type RibbonDayLabel = { day: string; weekday: string; number: number; month: string; full: string };
const RibbonDay = React.memo(function RibbonDay({ label, selected, preview, today, onPick, context, contextWidth, hasEvents, marker }: {
  label: RibbonDayLabel; selected: boolean; preview: boolean; today: string; onPick: (day: string) => void;
  context: RibbonDayLabel[]; contextWidth: number; hasEvents?: boolean; marker?: string;
}) {
  const past = label.day < today;
  return <Pressable testID={'ribbon-day-' + label.day} accessibilityRole="button" tabIndex={Platform.OS === 'web' ? -1 : undefined}
    {...(Platform.OS === 'web' ? { dataSet: { eventAvailability: hasEvents === undefined ? 'unknown' : hasEvents ? 'available' : 'empty' } } : {})}
    accessibilityLabel={marker ? label.full + ', ' + marker : label.full} accessibilityState={{ selected, disabled: past }} aria-pressed={selected}
    disabled={past} onPress={() => onPick(label.day)} style={[s.day, past && s.pastDay]}>
    {label.day === today && <View pointerEvents="none" accessibilityElementsHidden aria-hidden style={[s.pastContext, { width: contextWidth }]}>
      <View style={[s.contextRow, { width: context.length * STEP }]}>
        {context.map(item => <View key={item.day} testID={'ribbon-context-day-' + item.day} style={[s.day, s.pastDay]}>
          <Text style={s.weekday}>{item.weekday}</Text><Text style={s.number}>{item.number}</Text><Text style={s.month}>{item.month}</Text>
        </View>)}
      </View>
    </View>}
    <Text style={[s.weekday, preview && s.centerText]}>{label.weekday}</Text>
    <Text style={[s.number, hasEvents === false && s.emptyNumber, preview && s.centerText, selected && !preview && s.selectedNumber]}>{label.number}</Text>
    <Text style={[s.month, preview && s.centerText]}>{label.month}</Text>
    {!!marker && <View style={{position:'absolute',right:4,bottom:9,width:5,height:5,borderRadius:3,backgroundColor:preview?'white':colors.accent}}/>}
  </Pressable>;
});

export type DateRibbonSelectionHandle={finish:()=>string};
export function DiscoveryDateRibbon({ filters, onChange, onOpenChange, progress, source, expanded, calendarMotion, searching = false, center = null, minimumDay, maximumDay,onPreviewDay,selectionController,planningDayWithEvents }: {
  filters: EventFilters; onChange: (filters: EventFilters) => void;
  onOpenChange: (open: boolean) => void; progress: SharedValue<number>; source: DateRibbonSource; expanded: boolean;
  calendarMotion: SharedValue<DiscoveryControlPose>; searching?: boolean; center?: readonly [number, number] | null;
  /** Planning may start before 06:00 on the previous nightlife date. Discover keeps its defaults. */
  minimumDay?: string; maximumDay?: string; planningDayWithEvents?:string|null;
  /** Forms display the day under the marker and can finish a gesture before navigation. */
  onPreviewDay?:(day:string)=>void;selectionController?:React.Ref<DateRibbonSelectionHandle>;
}) {
  const { copy, language } = usePreferences('copy'), reduced = useReducedMotionPreference(), id = useId();
  const locale = language === 'ro' ? 'ro-RO' : 'en-GB', today = minimumDay ?? productToday();
  const selection = dateRibbonSelection(filters, today);
  const selectedRange = getDiscoveryCalendarRange(today, filters.date, filters);
  const playTick = useDateRibbonSound(expanded && !searching);
  const vibrate = useDateRibbonHaptics(expanded && !searching);
  const contextDays = useMemo(() => Array.from({ length: DATE_RIBBON_CONTEXT_DAYS }, (_, index) => shiftCalendarDay(today, index - DATE_RIBBON_CONTEXT_DAYS)), [today]);
  const setExpanded = onOpenChange;
  const calendar = useMemo(() => {const base=dateRibbonCalendar(today);return maximumDay?{...base,count:Math.max(1,Math.min(base.count,dateRibbonDayIndex(base,maximumDay)+1))}:base}, [today,maximumDay]);
  // Reuse Home's fully paginated catalogue; a date-filtered list cannot prove
  // that another day is empty. Unknown/error states keep their normal colors.
  const planning = planningDayWithEvents !== undefined;
  const catalogue = useHomeEvents(!planning && expanded && !searching);
  const eventRanges = useMemo(() => !planning && catalogue.data && !catalogue.isError
    ? dateRibbonEventRanges(catalogue.data, filters, center) : undefined,
    [planning, catalogue.data, catalogue.isError, filters.categories, filters.vibes, filters.city, filters.q,
      filters.distance, center?.[0], center?.[1], today]);
  const availability = useMemo(() => {
    const cache = new Map<string, boolean>();
    return (day: string) => {
      if (!eventRanges) return undefined;
      if (!cache.has(day)) {
        if (cache.size >= 512) cache.delete(cache.keys().next().value!);
        cache.set(day, eventRanges.some(range => day >= range.first && day <= range.last));
      }
      return cache.get(day);
    };
  }, [eventRanges]);
  const [preview, setPreview] = useState(selection || today), [width, setWidth] = useState(useWindowDimensions().width - 40);
  const [previewing, setPreviewing] = useState(false);
  const [bodyVisible, setBodyVisible] = useState(expanded);
  const bodyInteractive = expanded && bodyVisible && !searching;
  const list = useRef<VirtualizedListInstance>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const track = useRef<ViewInstance>(null);
  const trigger = useRef<ViewInstance>(null);
  const restoreFocus = useRef(false);
  const previewRef = useRef(preview), committed = useRef(selection), dragging = useRef(false), momentum = useRef(false), interacted = useRef(false);
  const programmatic = useRef(false);
  const mounted = useRef(true);
  const wasExpanded = useRef(false);
  const fullWidth = useSharedValue(width), sourcePoint = useSharedValue(source);
  const latest = useRef({ filters, onChange, calendar, today, expanded,onPreviewDay });
  latest.current = { filters, onChange, calendar, today, expanded,onPreviewDay };
  const formatters = useMemo(() => ({
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }),
    full: new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }),
    month: new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }),
    year: new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone: 'UTC' }),
  }), [locale]);
  // Formatting and native text views stay stable while the selected day moves.
  const labels = useMemo(() => {
    const format = (day: string): RibbonDayLabel => {
      const date = new Date(day + 'T12:00:00Z');
      return { day, weekday: formatters.weekday.format(date).replace(/\.$/, ''), number: Number(day.slice(-2)),
        month: formatters.month.format(date), full: formatters.full.format(date) };
    };
    const cache = new Map<string, RibbonDayLabel>();
    return { day: (day: string) => {
      let label = cache.get(day);
      if (!label) {
        if (cache.size >= 512) cache.delete(cache.keys().next().value!);
        label = format(day); cache.set(day, label);
      } else { cache.delete(day); cache.set(day, label); }
      return label;
    }, context: contextDays.map(format) };
  }, [contextDays, formatters]);
  const date = (day: string) => new Date(day + 'T12:00:00Z');
  const clearTimer = () => { clearTimeout(timer.current); timer.current = undefined; };
  const setDayPreview = (day: string) => { previewRef.current = day; setPreview(current => current === day ? current : day); };
  const updateScroll = (offset: number) => {
    if (!expanded) return;
    const index = dateRibbonIndex(offset, calendar.count), day = dateRibbonDayAt(calendar, index);
    if (!day) return;
    if(selectionController&&programmatic.current&&day!==committed.current)return;
    if (expanded && day !== previewRef.current && interacted.current && !programmatic.current) {
      if (!selectedRange && !previewing) setPreviewing(true);
      if (!hasNativeDateRibbonHaptics) vibrate();
      playTick();
    }
    setDayPreview(day);
    if(interacted.current&&!programmatic.current&&latest.current.onPreviewDay){
      committed.current=day;latest.current.onPreviewDay(day);
    }
  };
  const settle = () => {
    clearTimer();
    const current = latest.current;
    if (!mounted.current || programmatic.current || !current.expanded || !interacted.current || dragging.current || momentum.current) return;
    const day = previewRef.current < current.today ? current.today : previewRef.current;
    if (day !== previewRef.current) {
      programmatic.current = true; setDayPreview(day);
      list.current?.scrollToOffset({ offset: Math.max(0, dateRibbonDayIndex(current.calendar, day)) * STEP, animated: !reduced });
    }
    const next = withRibbonDay(current.filters, day, current.today);
    committed.current = day;
    if (next !== current.filters) current.onChange(next);
    setPreviewing(false);
  };
  useImperativeHandle(selectionController,()=>({finish:()=>{
    clearTimer();dragging.current=false;momentum.current=false;programmatic.current=true;
    const current=latest.current,day=previewRef.current<current.today?current.today:previewRef.current;
    setDayPreview(day);committed.current=day;
    list.current?.scrollToOffset({offset:Math.max(0,dateRibbonDayIndex(current.calendar,day))*STEP,animated:false});
    const next=withRibbonDay(current.filters,day,current.today);if(next!==current.filters)current.onChange(next);
    return day;
  }}),[]);
  useLayoutEffect(() => {
    interacted.current = false;
    setPreviewing(false);
    if (expanded && !wasExpanded.current) {
      const day = selection && selection >= today ? selection : today;
      setDayPreview(day);
    }
    wasExpanded.current = expanded;
    if (expanded) list.current?.scrollToOffset({ offset: Math.max(0, dateRibbonDayIndex(calendar, previewRef.current)) * STEP, animated: false });
  }, [calendar, width, expanded]);
  useLayoutEffect(() => { fullWidth.value = width; sourcePoint.value = source; }, [width, source, fullWidth, sourcePoint]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (searching) { restoreFocus.current = false; return; }
    if (expanded) restoreFocus.current = true;
    if (expanded ? !bodyInteractive : !restoreFocus.current) return;
    const frame = requestAnimationFrame(() => {
      if (!expanded) restoreFocus.current = false;
      (expanded ? track.current : trigger.current)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded, bodyInteractive, searching]);
  useLayoutEffect(() => {
    const target = Number(expanded);
    progress.value = reduced ? withTiming(target, { duration: 85 }) : withSpring(target, {
      ...(expanded ? DATE_RIBBON_OPEN_SPRING : DATE_RIBBON_CLOSE_SPRING),
      overshootClamping: !expanded,
    });
  }, [expanded, progress, reduced]);
  useEffect(() => {
    if (selection === committed.current) return;
    clearTimer(); committed.current = selection;
    setPreviewing(false);
    const day = selection && selection >= today ? selection : today;
    setDayPreview(day);
    if (expanded) list.current?.scrollToOffset({ offset: Math.max(0, dateRibbonDayIndex(calendar, day)) * STEP, animated: false });
  }, [selection, today, calendar, expanded]);
  useEffect(() => { if (searching) { clearTimer(); setExpanded(false); } }, [searching]);
  useEffect(() => {
    if (Platform.OS !== 'android' || !expanded || searching || minimumDay) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      clearTimer();
      setExpanded(false);
      return true;
    });
    return () => handler.remove();
  }, [expanded, searching, minimumDay, setExpanded]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(timer.current); }; }, []);
  const geometry = useDerivedValue(() => dateRibbonPresentation(progress.value, sourcePoint.value, fullWidth.value, reduced));
  useAnimatedReaction(() => geometry.value.body >= .45, (visible, previous) => {
    if (visible !== previous) runOnJS(setBodyVisible)(visible);
  });
  const sourceVisibility = useAnimatedStyle(() => ({ opacity: calendarMotion.value.opacity }));
  const surfaceMotion = useAnimatedStyle(() => {
    const sourceWeight = 1 - Math.max(0, Math.min(1, progress.value)), pose = calendarMotion.value;
    return { width: geometry.value.width, height: geometry.value.height,
      borderRadius: geometry.value.radius, transform: [{ translateX: geometry.value.x + pose.x * sourceWeight }, { translateY: geometry.value.y + pose.y * sourceWeight },
        { scale: 1 + (pose.scale - 1) * sourceWeight }] };
  });
  const clipMotion = useAnimatedStyle(() => ({ width: geometry.value.width, height: geometry.value.height, borderRadius: geometry.value.radius }));
  const expandedMotion = useAnimatedStyle(() => ({ opacity: geometry.value.body, transform: [{ translateX: geometry.value.bodyX }] }));
  const backMotion = useAnimatedStyle(() => ({ opacity: geometry.value.back }));
  const yearMotion = useAnimatedStyle(() => ({ opacity: geometry.value.body }));
  const iconMotion = useAnimatedStyle(() => ({ top: geometry.value.iconTop }));
  const calendarIconMotion = useAnimatedStyle(() => ({ opacity: 1 - geometry.value.reset }));
  const resetIconMotion = useAnimatedStyle(() => ({ opacity: geometry.value.reset }));
  const reset = () => {
    clearTimer(); interacted.current = false; programmatic.current = true;
    setPreviewing(false);
    setDayPreview(today); list.current?.scrollToOffset({ offset: 0, animated: false });
    onChange(withoutRibbonDay(filters));
  };
  const pick = (day: string) => {
    if (day < today || day > (maximumDay ?? '2100-12-31')) return;
    if (day !== committed.current) { vibrate(); playTick(); }
    clearTimer(); programmatic.current = true; setDayPreview(day); committed.current = day;
    const next = withRibbonDay(filters, day, today);
    if (next !== filters) onChange(next);
    const index = dateRibbonDayIndex(calendar, day);
    if (index >= 0) list.current?.scrollToOffset({ offset: index * STEP, animated: !reduced });
  };
  const latestPick = useRef(pick);
  useLayoutEffect(() => { latestPick.current = pick; });
  const pickDay = useCallback((day: string) => latestPick.current(day), []);
  const trackWidth = Math.max(STEP, width - 88);
  const trackCenter = width / 2 - 44;
  const paddingLeft = Math.max(0, trackCenter - STEP / 2), paddingRight = Math.max(0, trackWidth - trackCenter - STEP / 2);
  return <View testID="discovery-date-control" pointerEvents={searching ? 'none' : 'box-none'} aria-hidden={searching} accessibilityElementsHidden={searching}
    importantForAccessibility={searching ? 'no-hide-descendants' : 'auto'} style={s.root} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
    <MorphVisibility testID="discovery-date-material-layer" pointerEvents="box-none" style={StyleSheet.absoluteFill} opacityStyle={sourceVisibility}>
    {/* One permanently opaque native material is the button AND the ribbon.
        Only its inner content clips; the native press halo remains unmasked. */}
    <AnimatedGlassSurface testID="discovery-date-surface" interactive style={[s.surface, supportsLiquidGlass && s.nativeSurface, surfaceMotion]}>
      <Animated.View style={[s.clip, clipMotion]}>
        <Animated.View testID="discovery-calendar-morph-icon" pointerEvents="none" accessibilityElementsHidden aria-hidden style={[s.morphIcon, iconMotion]}>
          <Animated.View testID="discovery-calendar-glyph" style={[StyleSheet.absoluteFill, calendarIconMotion]}><CalendarDays size={16} color={colors.text}/></Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, resetIconMotion]}><RotateCcw size={16} color={colors.text}/></Animated.View>
        </Animated.View>
        <Pressable ref={trigger} testID="discovery-calendar-toggle" accessibilityRole="button" accessibilityLabel={copy('filters.calendar')}
          accessibilityState={{ expanded }} aria-hidden={expanded} accessibilityElementsHidden={expanded}
          importantForAccessibility={expanded ? 'no-hide-descendants' : 'auto'} tabIndex={expanded || searching ? -1 : 0}
          pointerEvents={expanded ? 'none' : 'auto'} onPress={() => setExpanded(true)} style={s.toggle}/>
        <View nativeID={id} testID={expanded ? 'discovery-date-ribbon' : undefined} style={StyleSheet.absoluteFill} pointerEvents={expanded ? 'box-none' : 'none'} aria-hidden={!expanded} accessibilityElementsHidden={!expanded} importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}>
          <Animated.View style={[s.back, backMotion]}>
            <Pressable testID="discovery-calendar-close" tabIndex={expanded && !searching ? 0 : -1} accessibilityRole="button" accessibilityLabel={copy('common.close')} onPress={() => { clearTimer(); setExpanded(false); }} style={s.action}><ChevronLeft size={18} color={colors.text}/></Pressable>
          </Animated.View>
          <View style={s.dayWindow} pointerEvents={bodyInteractive ? 'box-none' : 'none'} aria-hidden={!bodyInteractive} accessibilityElementsHidden={!bodyInteractive} importantForAccessibility={bodyInteractive ? 'auto' : 'no-hide-descendants'}>
          <Animated.View ref={track} collapsable={false} testID="discovery-date-track" style={[s.track, { width: trackWidth }, expandedMotion]} accessibilityLabel={copy('filters.chooseDay')}
            {...(Platform.OS === 'web' ? { tabIndex: bodyInteractive ? 0 : -1, onKeyDown: (event: RibbonKeyEvent) => {
              const key = (event as RibbonKeyEvent & { key?: string }).key ?? (event.nativeEvent as { key?: string }).key ?? '';
              const day = key === 'Home' ? today : ['ArrowLeft', 'ArrowRight'].includes(key) ? shiftCalendarDay(previewRef.current, key === 'ArrowRight' ? 1 : -1) : '';
              if (day) { event.preventDefault(); pick(day); }
              if (key === 'Escape') { event.preventDefault(); clearTimer(); setExpanded(false); }
            }, onWheel: () => { interacted.current = true; programmatic.current = false; } } : {})}>
            <DateRibbonHaptics enabled={expanded && !searching} stepWidth={STEP}/>
            <View pointerEvents="none" style={[s.center, { left: trackCenter - 22 }, !selectedRange && !previewing && s.centerNeutral]} />
            <DateRibbonMask>
            <VirtualizedList ref={list} horizontal data={calendar} getItem={dateRibbonDayAt} getItemCount={calendarItemCount}
              extraData={availability} keyExtractor={day => day} testID="discovery-date-scroll"
              showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingLeft, paddingRight }}
              getItemLayout={(_, index) => ({ index, length: STEP, offset: index * STEP })}
              // Coordinates stay fixed across months/years. Overscan prepares
              // nearby dates without mounting the entire calendar or rebasing.
              initialNumToRender={91} maxToRenderPerBatch={32} windowSize={31} updateCellsBatchingPeriod={16}
              snapToInterval={STEP} decelerationRate="fast" bounces={false} keyboardShouldPersistTaps="handled" scrollEventThrottle={1}
              onTouchStart={() => { interacted.current = true; programmatic.current = false; }}
              onPointerDown={() => { interacted.current = true; programmatic.current = false; }}
              onScrollBeginDrag={() => { interacted.current = true; programmatic.current = false; dragging.current = true; clearTimer(); }}
              onScrollEndDrag={event => { updateScroll(event.nativeEvent.contentOffset.x); dragging.current = false; clearTimer(); timer.current = setTimeout(settle, 160); }}
              onMomentumScrollBegin={() => { momentum.current = true; clearTimer(); }}
              onMomentumScrollEnd={event => { updateScroll(event.nativeEvent.contentOffset.x); momentum.current = false; settle(); }}
              onScroll={event => {
                updateScroll(event.nativeEvent.contentOffset.x);
                if (!dragging.current && !momentum.current) { clearTimer(); timer.current = setTimeout(settle, 160); }
              }}
              renderItem={({ item: day }) => <RibbonDay label={labels.day(day)} selected={Boolean(selectedRange && day >= selectedRange.first && day <= selectedRange.last)} preview={preview === day}
                today={today} onPick={pickDay} context={labels.context} contextWidth={paddingLeft} hasEvents={day===planningDayWithEvents||availability(day)}
                marker={day===planningDayWithEvents?copy('eventProgram.known'):undefined}/>}/>
            </DateRibbonMask>
          </Animated.View>
          </View>
          <Animated.View style={[s.reset, yearMotion]} pointerEvents={bodyInteractive ? 'auto' : 'none'} aria-hidden={!bodyInteractive} accessibilityElementsHidden={!bodyInteractive}>
            <Pressable testID="discovery-calendar-reset" tabIndex={bodyInteractive ? 0 : -1} accessibilityRole="button" accessibilityLabel={copy('filters.clearDates')} onPress={reset} style={s.action}>
              <View style={{width:16,height:17}}/><Text style={s.year}>{formatters.year.format(date(preview))}</Text>
            </Pressable>
          </Animated.View>
        </View>
      </Animated.View>
    </AnimatedGlassSurface>
    </MorphVisibility>
  </View>;
}
const s = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, width: '100%', maxWidth: 620, height: 54, zIndex: 20 },
  surface: { position: 'absolute', top: 0, left: 0, backgroundColor: '#121418ed', borderWidth: 1, borderColor: '#ffffff1a' },
  nativeSurface: { borderWidth: 0 },
  clip: { overflow: 'hidden' },
  morphIcon: { position: 'absolute', right: 14, width: 16, height: 16, zIndex: 1 },
  toggle: { ...StyleSheet.absoluteFill, borderRadius: 22, zIndex: 2 },
  back: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  reset: { position: 'absolute', top: 0, bottom: 0, right: 0 },
  dayWindow: { position: 'absolute', top: 0, bottom: 0, left: 44, right: 44, overflow: 'hidden' },
  action: { width: 44, height: '100%', alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', right: 0, top: 0, height: 54, overflow: 'hidden' },
  center: { position: 'absolute', top: 2, height: 48, width: 44, borderRadius: 13, borderCurve: 'continuous', backgroundColor: colors.accent },
  centerNeutral: { backgroundColor: '#ffffff12' },
  selectedNumber: { color: colors.accent, textDecorationLine: 'underline' },
  day: { width: STEP, height: 54, alignItems: 'center', justifyContent: 'center', gap: 1 },
  pastDay: { opacity: 0.35 },
  pastContext: { position: 'absolute', right: STEP, top: 0, height: 54, overflow: 'hidden' },
  contextRow: { position: 'absolute', right: 0, top: 0, height: 54, flexDirection: 'row' },
  weekday: { color: colors.muted, fontSize: 9, fontWeight: '500', textTransform: 'uppercase' },
  number: { color: colors.text, fontSize: 21, fontWeight: '700', lineHeight: 23, fontVariant: ['tabular-nums'] },
  emptyNumber: { color: colors.muted },
  month: { color: colors.muted, fontSize: 8, lineHeight: 10, fontWeight: '500' },
  year: { color: colors.muted, fontSize: 9, lineHeight: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  centerText: { color: 'white' },
});
