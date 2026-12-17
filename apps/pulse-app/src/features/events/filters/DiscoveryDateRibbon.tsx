"use client";
import { useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CalendarDays, ChevronLeft, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, type MotionValue } from 'framer-motion';
import { DATE_RIBBON_OPEN_SPRING, DATE_RIBBON_CLOSE_SPRING, dateRibbonPresentation, type DateRibbonSource } from '@packages/app-core/events/dateRibbon';
import type { EventFilters } from '@packages/app-core/events/types';
import { productToday, shiftCalendarDay } from '@packages/app-core/events/discoveryFilters';
import { DATE_RIBBON_CONTEXT_DAYS, DATE_RIBBON_DAY_WIDTH as STEP, dateRibbonDaysInRanges, dateRibbonEventRanges, dateRibbonIndex, dateRibbonSelection, dateRibbonWindow, withRibbonDay, withoutRibbonDay } from '@packages/app-core/events/dateRibbon';
import { getDiscoveryCalendarRange } from '@packages/app-core/events/dateFilters';
import { User } from '@/core/DataProvider';
import { useDataProvider } from '@/core/DataProviderContext';
import { useBackLayer } from '@/lib/navigation/useBackLayer';
import s from './dateRibbon.module.css';

export function DiscoveryDateRibbon({ filters, onChange, onOpenChange, progress, sourceRef, sourceBounds, expanded, hidden = false, center = null, minimumDay, maximumDay, commitOnPreview=false, commitSelectionRef, planningDayWithEvents }: {
  filters: EventFilters; onChange: (filters: EventFilters) => void; hidden?: boolean;
  onOpenChange: (open: boolean) => void; progress: MotionValue<number>; sourceRef: RefObject<HTMLElement | null>; expanded: boolean;
  sourceBounds?: MotionValue<DateRibbonSource>;
  center?: readonly [number, number] | null;
  minimumDay?: string; maximumDay?: string; planningDayWithEvents?:string|null;
  /** Editors share their visible draft immediately; Discover keeps settled filtering. */
  commitOnPreview?: boolean; commitSelectionRef?: RefObject<(()=>string)|null>;
}) {
  const { t, i18n } = useTranslation(), id = useId(), today = minimumDay??productToday(), lastDay=maximumDay??'2100-12-31', reduced = useReducedMotion();
  const windowFor=useMemo(()=>(day:string)=>dateRibbonWindow(day,today).filter(value=>value<=lastDay),[today,lastDay]);
  const selection = dateRibbonSelection(filters, today), locale = i18n.language.startsWith('ro') ? 'ro-RO' : 'en-GB';
  const selectedRange = getDiscoveryCalendarRange(today, filters.date, filters);
  const contextDays = useMemo(() => Array.from({ length: DATE_RIBBON_CONTEXT_DAYS }, (_, index) => shiftCalendarDay(today, index - DATE_RIBBON_CONTEXT_DAYS)), [today]);
  const setExpanded = onOpenChange;
  const [days, setDays] = useState(() => windowFor(selection || today));
  const { user, loading: authLoading } = useDataProvider();
  const [availabilityRequested, setAvailabilityRequested] = useState(false);
  const planning = planningDayWithEvents !== undefined;
  useEffect(() => { if (expanded && !planning) setAvailabilityRequested(true); }, [expanded,planning]);
  const catalogue = User.useEvents(user, authLoading || planning || !availabilityRequested);
  const eventRanges = useMemo(() => !planning && availabilityRequested && !catalogue.eventsLoading && !catalogue.eventsError
    ? dateRibbonEventRanges(catalogue.events, filters, center) : undefined,
    [planning, availabilityRequested, catalogue.events, catalogue.eventsLoading, catalogue.eventsError,
      filters.categories, filters.vibes, filters.city, filters.q, filters.distance, center?.[0], center?.[1], today]);
  const eventDays = useMemo(() => eventRanges && dateRibbonDaysInRanges(eventRanges, days), [eventRanges, days]);
  const [preview, setPreview] = useState(selection || today);
  const [previewing, setPreviewing] = useState(false);
  const scroll = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null), programmatic = useRef(false);
  const fullWidth = useMotionValue(350), fallbackSource = useMotionValue<DateRibbonSource>({ x: 264, y: 0 }), [width, setWidth] = useState(350);
  const source = sourceBounds ?? fallbackSource;
  const geometry = useTransform(() => dateRibbonPresentation(progress.get(), source.get(), fullWidth.get(), !!reduced));
  const surfaceWidth = useTransform(() => geometry.get().width);
  const surfaceHeight = useTransform(() => geometry.get().height);
  const surfaceTop = useTransform(() => geometry.get().y);
  const surfaceLeft = useTransform(() => geometry.get().x);
  const surfaceRadius = useTransform(() => geometry.get().radius);
  const bodyOpacity = useTransform(() => geometry.get().body);
  const bodyX = useTransform(() => geometry.get().bodyX);
  const backOpacity = useTransform(() => geometry.get().back);
  const calendarOpacity = useTransform(() => 1 - geometry.get().reset);
  const resetOpacity = useTransform(() => geometry.get().reset);
  const iconTop = useTransform(() => geometry.get().iconTop);
  const bodyGate = useTransform(() => geometry.get().body >= .45);
  const [bodyVisible, setBodyVisible] = useState(() => bodyGate.get());
  useMotionValueEvent(bodyGate, 'change', setBodyVisible);
  const bodyInteractive = expanded && bodyVisible && !hidden;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), initializing = useRef(false);
  const previewRef = useRef(preview), committed = useRef(selection);
  const wasExpanded = useRef(false);
  const restoreFocus = useRef(false);
  const latest = useRef({ filters, onChange, days, today, expanded }); latest.current = { filters, onChange, days, today, expanded };
  useBackLayer(expanded, () => setExpanded(false));
  const formatters = useMemo(() => ({
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }),
    full: new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' }),
    month: new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }),
    year: new Intl.DateTimeFormat(locale, { year: 'numeric', timeZone: 'UTC' }),
  }), [locale]);
  const date = (day: string) => new Date(day + 'T12:00:00Z');
  const labels = useMemo(() => new Map([...contextDays, ...days].map(day => {
    const value = new Date(day + 'T12:00:00Z');
    return [day, { weekday: formatters.weekday.format(value).replace(/\.$/, ''), number: Number(day.slice(-2)),
      month: formatters.month.format(value), full: formatters.full.format(value) }] as const;
  })), [contextDays, days, formatters]);
  const clearTimer = () => { clearTimeout(timer.current); timer.current = undefined; };
  const setDayPreview = (day: string) => { previewRef.current = day; setPreview(value => value === day ? value : day); };
  const settle = () => {
    clearTimer(); const current = latest.current;
    if (!current.expanded || initializing.current || programmatic.current) return;
    const day = previewRef.current < current.today ? current.today : previewRef.current>lastDay?lastDay:previewRef.current;
    if (day !== previewRef.current) {
      programmatic.current = true; setDayPreview(day);
      scroll.current?.scrollTo({ left: current.days.indexOf(day) * STEP, behavior: reduced ? 'instant' : 'smooth' });
    }
    const next = withRibbonDay(current.filters, day, current.today);
    committed.current = day;
    if (next !== current.filters) current.onChange(next);
    setPreviewing(false);
    const index = current.days.indexOf(day);
    if (index < 12 || index > current.days.length - 13) {
      const window = windowFor(day);
      if (window[0] !== current.days[0]) setDays(window);
    }
  };
  useImperativeHandle(commitSelectionRef,()=>()=>{
    clearTimer();const current=latest.current,node=scroll.current;
    // A tapped day is already the working selection while its smooth scroll is
    // still travelling. Sampling an intermediate frame here would save a neighbour.
    const candidate=programmatic.current?committed.current??previewRef.current:!initializing.current&&node?current.days[dateRibbonIndex(node.scrollLeft,current.days.length)]:previewRef.current;
    const day=candidate&&candidate>=current.today&&candidate<=lastDay?candidate:current.today;
    programmatic.current=true;setDayPreview(day);committed.current=day;
    node?.scrollTo({left:Math.max(0,current.days.indexOf(day))*STEP,behavior:'instant'});
    const next=withRibbonDay(current.filters,day,current.today);if(next!==current.filters)current.onChange(next);
    return day;
  });
  useLayoutEffect(() => {
    if (!expanded || !wasExpanded.current) setPreviewing(false);
    if (expanded && !wasExpanded.current) {
      const day = selection && selection >= today ? selection : today;
      setDayPreview(day);
      const window = windowFor(day);
      if (window[0] !== days[0]) setDays(window);
    }
    wasExpanded.current = expanded;
    if (!expanded || !scroll.current) return;
    initializing.current = true;
    scroll.current.scrollLeft = Math.max(0, days.indexOf(previewRef.current)) * STEP;
    const frame = requestAnimationFrame(() => { initializing.current = false; });
    return () => cancelAnimationFrame(frame);
  }, [expanded, days]);
  useEffect(() => {
    if (hidden) { restoreFocus.current = false; return; }
    if (expanded) restoreFocus.current = true;
    if (expanded ? !bodyInteractive : !restoreFocus.current) return;
    const frame = requestAnimationFrame(() => {
      if (!expanded) restoreFocus.current = false;
      (expanded ? scroll.current : trigger.current)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded, bodyInteractive, hidden]);
  useLayoutEffect(() => {
    animate(progress, Number(expanded), reduced ? { duration: .085 } : {
      type: 'spring', ...(expanded ? DATE_RIBBON_OPEN_SPRING : DATE_RIBBON_CLOSE_SPRING),
      restDelta: .002, restSpeed: .04,
    });
  }, [expanded, progress, reduced]);
  useEffect(() => () => progress.stop(), [progress]);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const update = () => {
      const { left, top, width } = node.getBoundingClientRect(), anchor = sourceRef.current?.getBoundingClientRect();
      fullWidth.set(width);
      setWidth(width);
      if (anchor) source.set({ x: anchor.left - left, y: anchor.top - top, width: anchor.width, height: anchor.height });
    };
    update(); const observer = new ResizeObserver(update); observer.observe(node);
    for (const control of Array.from(sourceRef.current?.parentElement?.children ?? [])) observer.observe(control);
    return () => observer.disconnect();
  }, [hidden, fullWidth, sourceRef, source]);
  useEffect(() => {
    if (selection === committed.current) return;
    clearTimer(); committed.current = selection;
    setPreviewing(false);
    const day = selection && selection >= today ? selection : today;
    setDayPreview(day); setDays(windowFor(day));
  }, [selection, today]);
  useEffect(() => { if (hidden) { clearTimer(); setExpanded(false); } }, [hidden]);
  useEffect(() => () => { clearTimeout(timer.current); }, []);
  useEffect(() => {
    const node = scroll.current;
    if (!expanded || !node) return;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      programmatic.current = false;
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      event.preventDefault();
      node.scrollLeft += event.deltaY;
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, [expanded]);
  const pick = (day: string) => {
    if (day < today || day > lastDay) return;
    clearTimer(); programmatic.current = true; setDayPreview(day); committed.current = day;
    const next = withRibbonDay(filters, day, today);
    if (next !== filters) onChange(next);
    const index = days.indexOf(day);
    if (index < 0) setDays(windowFor(day));
    else scroll.current?.scrollTo({ left: index * STEP, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  };
  if (hidden) return null;
  const trackWidth = Math.max(STEP, width - 88), trackCenter = width / 2 - 44;
  const paddingLeft = Math.max(0, trackCenter - STEP / 2), paddingRight = Math.max(0, trackWidth - trackCenter - STEP / 2);
  return <div ref={root} className={s.root} data-testid="discovery-date-control">
    <motion.div className={s.surface} data-testid="discovery-date-surface" initial={false}
      style={{ width: surfaceWidth, height: surfaceHeight, x: surfaceLeft, y: surfaceTop, borderRadius: surfaceRadius }}>
      <motion.div data-testid="discovery-calendar-morph-icon" className={s.morphIcon} aria-hidden style={{ top: iconTop }}>
        <motion.span data-testid="discovery-calendar-glyph" className={s.iconLayer} style={{opacity:calendarOpacity}}><CalendarDays size={16}/></motion.span>
        <motion.span className={s.iconLayer} style={{opacity:resetOpacity}}><RotateCcw size={16}/></motion.span>
      </motion.div>
      <button ref={trigger} type="button" data-testid="discovery-calendar-toggle" className={s.toggle} aria-label={t('filters.calendar')} aria-expanded={expanded}
        inert={expanded ? true : undefined} onClick={()=>setExpanded(true)}/>
      <div id={id} data-testid={expanded ? 'discovery-date-ribbon' : undefined} className={s.row} inert={!expanded ? true : undefined}>
        <motion.button type="button" data-testid="discovery-calendar-close" className={`${s.headerAction} ${s.back}`} style={{ opacity: backOpacity }} aria-label={t('common.close')} onClick={() => { clearTimer(); setExpanded(false); }}><ChevronLeft size={18} aria-hidden/></motion.button>
        <div className={s.dayWindow} inert={!bodyInteractive ? true : undefined}>
        <motion.div className={s.track} style={{ width: trackWidth, opacity: bodyOpacity, x: bodyX }} data-testid="discovery-date-track">
          <div className={s.center} data-highlighted={Boolean(selectedRange || previewing)} style={{left:trackCenter-22}} aria-hidden/>
          <div ref={scroll} data-testid="discovery-date-scroll" className={s.scroll} style={{paddingLeft,paddingRight}} tabIndex={bodyInteractive ? 0 : -1} role="group" aria-label={t('filters.chooseDay')} aria-describedby={id + '-hint'}
            onKeyDown={event => {
              if (event.key === 'Escape') { event.preventDefault(); setExpanded(false); }
              const day = event.key === 'Home' ? today : ['ArrowLeft', 'ArrowRight'].includes(event.key) ? shiftCalendarDay(previewRef.current, event.key === 'ArrowRight' ? 1 : -1) : '';
              if (day) { event.preventDefault(); pick(day); }
            }}
            onPointerDown={() => { programmatic.current = false; }}
            onScroll={event => {
              if (!expanded) return;
              const index = dateRibbonIndex(event.currentTarget.scrollLeft, days.length), day = days[index];
              if (day) {
                if (expanded && day !== previewRef.current && !initializing.current && !programmatic.current) {
                  if (!selectedRange && !previewing) setPreviewing(true);
                  const crossed = Math.abs(index - days.indexOf(previewRef.current));
                  for (let step = 0; step < crossed; step++) navigator.vibrate?.(5);
                }
                if(!commitOnPreview||!programmatic.current)setDayPreview(day);
                if(commitOnPreview&&!initializing.current&&!programmatic.current&&day>=today&&day<=lastDay){
                  committed.current=day;const next=withRibbonDay(latest.current.filters,day,today);if(next!==latest.current.filters)latest.current.onChange(next);
                }
              }
              if (!initializing.current) { clearTimer(); timer.current = setTimeout(settle, 160); }
            }}>
            {days.map(day => <button key={day} type="button" tabIndex={-1} data-testid={'ribbon-day-' + day} className={s.day} data-centered={preview === day} data-event-availability={planningDayWithEvents===day?'available':eventDays ? eventDays.has(day) ? 'available' : 'empty' : 'unknown'} aria-label={labels.get(day)!.full+(planningDayWithEvents===day?', '+t('eventProgram.known'):'')} aria-pressed={Boolean(selectedRange && day >= selectedRange.first && day <= selectedRange.last)} disabled={day < today} onClick={() => pick(day)}>
              {day === today && <span className={s.pastContext} aria-hidden style={{ width: paddingLeft }}>
                <span className={s.contextRow} style={{ width: contextDays.length * STEP }}>{contextDays.map(contextDay => <span key={contextDay} data-testid={'ribbon-context-day-' + contextDay} className={`${s.day} ${s.pastDay}`}>
                  <span className={s.weekday}>{labels.get(contextDay)!.weekday}</span><span className={s.number}>{labels.get(contextDay)!.number}</span><span className={s.month}>{labels.get(contextDay)!.month}</span>
                </span>)}</span>
              </span>}
              <span className={s.weekday}>{labels.get(day)!.weekday}</span><span className={s.number}>{labels.get(day)!.number}</span><span className={s.month}>{labels.get(day)!.month}</span>
              {planningDayWithEvents===day&&<span aria-hidden style={{position:'absolute',right:4,bottom:9,width:5,height:5,borderRadius:3,background:'currentColor'}}/>}
            </button>)}
          </div>
        </motion.div>
        </div>
        <motion.button type="button" data-testid="discovery-calendar-reset" aria-label={t('filters.clearDates')} className={`${s.headerAction} ${s.calendarAction}`}
          style={{ opacity: bodyOpacity }} inert={!bodyInteractive ? true : undefined}
          onClick={()=>{clearTimer();programmatic.current=true;setPreviewing(false);setDayPreview(today);setDays(windowFor(today));onChange(withoutRibbonDay(filters));}}>
          <span style={{width:16,height:17}} aria-hidden/><span className={s.year}>{formatters.year.format(date(preview))}</span>
        </motion.button>
        <p id={id + '-hint'} className="sr-only">{t('filters.dateRibbonHint')}</p>
      </div>
    </motion.div>
  </div>;
}
