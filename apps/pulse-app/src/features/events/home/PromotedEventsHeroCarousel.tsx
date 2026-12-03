"use client";

import { readHomeValue, rememberHomeValue } from "./deviceStorage";
import { motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, MapPin, Pause, Play } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useEventDetails } from "@/components/EventDetailsSheet";
import type { Event, PromotedEvent } from "@/core/DataProvider";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";

export interface HomeSlide {
  key: string;
  event: Event;
  campaignId?: string;
  endsAt?: string | null;
  soldOut?: boolean;
  label?: "promoted" | "tonight" | "live" | "upcoming";
}

const labels = { promoted: "promotions.sponsored", tonight: "home.tonight", live: "common.liveNow", upcoming: "home.upcoming" };
const isEligible = (item: HomeSlide) => !document.hidden && Date.parse(item.event.endTime) > Date.now()
  && (!item.endsAt || Date.parse(item.endsAt) > Date.now());

export function HeroCarouselContent({ items, interval, suspended = false, returnToken = 0, context, canOpen, onMetric }: {
  items: readonly HomeSlide[]; interval: number; suspended?: boolean; returnToken?: number; context?: string;
  onMetric?: (item: HomeSlide, metric: "click" | "impression") => void;
  canOpen?: () => boolean;
}) {
  const { t } = useTranslation();
  const { open } = useEventDetails();
  const reduced = useReducedMotion();
  const hero = useRef<HTMLDivElement>(null);
  const pointer = useRef<{x: number; y: number} | null>(null);
  const suppressClick = useRef(false);
  const [touching, setTouching] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const [choice, setChoice] = useState("");
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const last = useRef<HomeSlide | undefined>(undefined);
  const position = useRef(0);
  const handledReturn = useRef(returnToken);
  const lastStepAt = useRef(-Infinity);
  const initialized = useRef(false);
  const selected = items.find(item => item.key === choice) || items[Math.min(position.current, items.length - 1)];
  const imageId = (item: HomeSlide) => item.key + "|" + item.event.bannerUrl;
  const previous = items.find(item => last.current?.key === item.key && item.event.bannerUrl === last.current.event.bannerUrl);
  const active = suspended && previous ? previous :
    selected && (loaded.has(imageId(selected)) || !previous) ? selected : previous;
  const keys = JSON.stringify(items.map(item => item.key));
  useEffect(() => {
    if (!items.length || initialized.current) return;
    initialized.current = true;
    if (context) {
      const cursor = readHomeValue("spottr:hero:" + context);
      const old = items.findIndex(item => item.key === cursor);
      const manualPause = readHomeValue("spottr:hero-paused") === "1";
      if (old >= 0) setChoice(items[(old + (manualPause || reduced ? 0 : 1)) % items.length]!.key);
      setPaused(manualPause);
    }
  }, [context, items]);
  useEffect(() => {
    if (!active) return;
    last.current = active;
    position.current = items.findIndex(item => item.key === active.key);
    if (context) rememberHomeValue("spottr:hero:" + context, active.key);
  }, [active, context, items]);
  useEffect(() => {
    if (suspended && previous) setChoice(previous.key);
  }, [suspended, previous?.key]);
  useEffect(() => {
    if (!hero.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting && entry.intersectionRatio >= .4), { threshold: [.4] });
    observer.observe(hero.current);
    return () => observer.disconnect();
  }, []);
  const step = useCallback((direction: number) => {
    const ids: string[] = JSON.parse(keys);
    if (ids.length < 2) return;
    lastStepAt.current = performance.now();
    setChoice(current => {
      const index = ids.indexOf(current);
      return ids[((index >= 0 ? index : position.current) + direction + ids.length) % ids.length]!;
    });
  }, [keys]);
  useEffect(() => {
    if (handledReturn.current === returnToken || suspended || touching || !items.length) return;
    handledReturn.current = returnToken;
    // A swipe, timer or second foreground signal in the same fade already advanced the banner.
    if (!paused && !focus && !reduced && performance.now() - lastStepAt.current >= 450) step(1);
  }, [returnToken, suspended, paused, focus, reduced, touching, items.length, step]);
  useEffect(() => {
    if (suspended || !visible || document.hidden || hover || focus || paused || touching || reduced || items.length < 2) return;
    const timer = window.setTimeout(() => { if (!document.hidden) step(1); }, interval);
    return () => window.clearTimeout(timer);
  }, [choice, suspended, visible, hover, focus, paused, touching, reduced, items.length, interval, step, returnToken]);
  useEffect(() => {
    if (active && visible && !suspended && isEligible(active)) onMetric?.(active, "impression");
  }, [active, visible, suspended, onMetric]);
  const control = "grid size-11 place-items-center rounded-full border border-white/15 bg-black/60 text-white focus-visible:outline-2";
  return <section aria-label={t("promotions.recommended")} aria-roledescription={t("common.carousel")} className="app-page-gutter mx-auto mt-6 max-w-7xl">
    <div ref={hero} className="relative overflow-hidden rounded-[26px] bg-[#19181c] shadow-2xl shadow-black/30 md:rounded-[32px]"
      onPointerEnter={e => { if (e.pointerType === "mouse") setHover(true); }} onPointerLeave={() => setHover(false)}
      onFocusCapture={e => setFocus(e.target.matches(":focus-visible"))}
      onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false); }}>
      <button type="button" className="relative block min-h-56 w-full touch-pan-y overflow-hidden text-left focus-visible:ring-inset focus-visible:ring-2 focus-visible:ring-primary aspect-[4/3] sm:aspect-[16/8] lg:aspect-[21/8]"
        disabled={!active || suspended} data-home-hero={active?.key}
        onPointerDown={e => { pointer.current = { x: e.clientX, y: e.clientY }; suppressClick.current = false; setTouching(true); e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerCancel={() => { pointer.current = null; setTouching(false); }}
        onLostPointerCapture={() => { pointer.current = null; setTouching(false); }}
        onPointerUp={e => {
          const start = pointer.current;
          pointer.current = null;
          setTouching(false);
          if (!start) return;
          const dx = e.clientX - start.x, dy = e.clientY - start.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return;
          suppressClick.current = true;
          if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
        }}
        onClick={click => {
          const swiped = suppressClick.current;
          suppressClick.current = false;
          if (swiped && click.detail > 0) return;
          if (!active || suspended || !isEligible(active) || canOpen && !canOpen()) return;
          onMetric?.(active, "click"); open(active.event);
        }}>
        {items.map(item => <motion.div key={imageId(item)} aria-hidden="true" className="pointer-events-none absolute inset-0"
          initial={false} animate={{ opacity: item.key === active?.key ? 1 : 0, scale: reduced || item.key === active?.key ? 1 : 1.025 }}
          transition={{ duration: reduced ? 0 : .38, ease: "easeOut" }}>
          <Image src={item.event.bannerUrl || "/party-event.webp"} alt="" fill loading="eager" sizes="(max-width: 768px) 100vw, 1280px" className="object-cover"
            onLoad={() => setLoaded(current => current.has(imageId(item)) ? current : new Set(current).add(imageId(item)))}
            onError={e => { const img = e.currentTarget; if (!img.src.endsWith("/party-event.webp")) { img.srcset = ""; img.src = "/party-event.webp"; } }} />
        </motion.div>)}
        {active && <div className="relative z-10 flex min-h-56 h-full flex-col items-start justify-between gap-6 bg-gradient-to-t from-black/95 via-black/30 to-black/20 p-5 sm:p-8">
          <span className="rounded-full bg-black/65 px-3 py-1.5 text-xs font-semibold text-white">{formatEventDateShort(active.event.startTime)} · {formatEventTime(active.event.startTime)}</span>
          <div className="max-w-3xl"><p className="mb-2 text-xs font-bold text-white">{active.label ? t(labels[active.label]) : active.event.category}{active.soldOut && " · " + t("checkout.soldOut")}</p>
            <h3 className="line-clamp-2 text-2xl leading-tight font-black tracking-tight sm:text-4xl md:text-5xl">{active.event.title}</h3>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-white/85"><MapPin size={16} className="shrink-0"/><span className="line-clamp-2">{[active.event.locationName, active.event.city].filter(Boolean).join(" · ")}</span></p>
          </div>
        </div>}
      </button>
      {context && items.length > 1 && <div className="absolute right-3 top-3 z-20 flex gap-1">
        <button type="button" aria-label={t("common.back")} className={control} onClick={() => step(-1)}><ChevronLeft size={17}/></button>
        {!reduced && <button type="button" aria-label={t(paused ? "localHome.resume" : "localHome.pause")} className={control}
          onClick={() => { rememberHomeValue("spottr:hero-paused", paused ? "0" : "1"); setPaused(!paused); }}>{paused ? <Play size={16}/> : <Pause size={16}/>}</button>}
        <button type="button" aria-label={t("common.next")} className={control} onClick={() => step(1)}><ChevronRight size={17}/></button>
      </div>}
    </div>
  </section>;
}

export function PromotedEventsHeroCarousel({ items, autoPlayInterval = 4500, onEventOpen, onEventVisible }: {
  items: readonly PromotedEvent[]; autoPlayInterval?: number; onEventOpen?: (item: PromotedEvent) => void; onEventVisible?: (item: PromotedEvent) => void;
}) {
  return <HeroCarouselContent interval={autoPlayInterval} items={items.map(item => ({ ...item, key: item.campaignId }))}
    onMetric={(slide, metric) => {
      const item = items.find(candidate => candidate.campaignId === slide.campaignId);
      if (item) (metric === "click" ? onEventOpen : onEventVisible)?.(item);
    }} />;
}
