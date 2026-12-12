"use client";

import Image from "next/image";
import { ChevronUp, Layers } from "lucide-react";
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  createCarouselCatalogue, carouselCardTap, carouselNeedsSettle, carouselNeighborReveal, carouselPresentationSpring, carouselRailWindow, carouselRebase, carouselReleaseTarget, clampCarousel, isIPhoneBrowser, mapCardPresentation,
  MAP_CARD_GAP, MAP_CARD_HEIGHT, MAP_CARD_PADDING, MAP_CARD_PEEK, MAP_PILL_HEIGHT, MAP_RAIL_SPRING,
} from "@packages/app-core/events/map/carouselGestures";
import { continuousCornerPath } from "@packages/app-core/navigation/continuousCornerPath";
import { attachMapCarouselPointer, type MapCarouselPointerCallbacks } from "@packages/browser-core/maps/carouselPointer";
import { isEventLive } from '@packages/app-core/events/live';
import type { Event } from "@/core/DataProvider";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import styles from "./eventMapCarousel.module.css";

type Props = {
  events: Event[]; now?:number;
  activeIndex: number;
  initiallyCollapsed: boolean;
  pinRevision: number;
  filterKey?:string;
  generalCount?:number;
  onClosed?:(revision:number)=>void;
  onCollapsed: (value: boolean) => void;
  onSelect: (id: string) => void;
  onOpen: (event: Event) => void;
  onClearance: (bottom: number) => void;
  onClosedClearance: (bottom: number) => void;
};

export function MapEventsCarousel({ events: incoming, now, activeIndex: requested, filterKey, initiallyCollapsed, pinRevision, generalCount, onClosed, onCollapsed, onSelect, onOpen, onClearance, onClosedClearance }: Props) {
  const { t } = useTranslation();
  const latestClose=useRef({pinRevision,onClosed,onSelect});
  latestClose.current={pinRevision,onClosed,onSelect};
  const morphRevision=useRef(0);
  const reduced = useReducedMotion();
  const tray = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const label = useRef<HTMLSpanElement>(null);
  const pointerCallbacks = useRef<MapCarouselPointerCallbacks>(null!);
  const target = useRef(Number(!initiallyCollapsed));
  const railRevision = useRef(0);
  const railTarget = useRef(requested);
  const railManual = useRef(false);
  const dragging = useRef<string | null>(null);
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const [dimensions, setDimensions] = useState({ width: 0, height: MAP_CARD_HEIGHT, pillWidth: 148, pillHeight: MAP_PILL_HEIGHT });
  const [iPhone, setIPhone] = useState(false);
  const progress = useMotionValue(Number(!initiallyCollapsed));
  const position = useMotionValue(requested);
  const focal = useMotionValue(requested);
  const [catalogue] = useState(() => createCarouselCatalogue<Event>());
  const [, refreshCatalogue] = useState(0);
  const moving = () => !!dragging.current || progress.isAnimating() || position.isAnimating();
  const {events, activeIndex} = catalogue.read(incoming, requested, pinRevision, filterKey, moving);
  const idleFrame = useRef(0);
  const flushCatalogue = () => {
    if (!catalogue.pending || idleFrame.current) return;
    idleFrame.current = requestAnimationFrame(() => {
      idleFrame.current = 0;
      if (catalogue.pending && !moving()) refreshCatalogue(v => v + 1);
    });
  };
  useMotionValueEvent(progress, 'animationComplete', flushCatalogue);
  useMotionValueEvent(position, 'animationComplete', flushCatalogue);
  useMotionValueEvent(progress, 'animationCancel', flushCatalogue);
  useMotionValueEvent(position, 'animationCancel', flushCatalogue);
  useLayoutEffect(() => () => cancelAnimationFrame(idleFrame.current), []);
  const ids = useMemo(() => events.map(event => event.id), [events]);
  const order = ids.join(",");
  const synced = useRef({ activeIndex, ids, order, pinRevision });
  const last = events.length - 1;
  const cardWidth = Math.max(1, dimensions.width - 2 * MAP_CARD_PADDING);
  const pillWidth = Math.min(cardWidth, dimensions.pillWidth);
  const stride = cardWidth + MAP_CARD_GAP;
  const travel = Math.max(72, dimensions.height - dimensions.pillHeight);
  const count = t("eventMap.resultCount", { count: generalCount ?? events.length });
  const [windowIndex, setWindowIndex] = useState(activeIndex);
  const windowAnchor = useRef(activeIndex);
  useMotionValueEvent(position, "change", value => {
    const index = Math.round(value);
    if (Math.abs(index - windowAnchor.current) > 1) {
      windowAnchor.current = index;
      setWindowIndex(index);
    }
  });

  useLayoutEffect(() => {
    setIPhone(isIPhoneBrowser(navigator.userAgent));
    const node = tray.current;
    const measure = label.current;
    if (!node || !measure) return;
    const layout = () => {
      if (!node.offsetWidth) return;
      const next = { width: node.offsetWidth, height: node.offsetHeight, pillWidth: Math.min(node.offsetWidth, measure.offsetWidth), pillHeight: measure.offsetHeight };
      setDimensions(current => Object.keys(next).every(key => next[key as keyof typeof next] === current[key as keyof typeof next]) ? current : next);
      if (node.offsetParent instanceof HTMLElement) {
        const bottom = node.offsetParent.clientHeight - node.offsetTop + 8;
        onClearance(bottom);
        onClosedClearance(bottom - next.height + next.pillHeight);
      }
    };
    const observer = new ResizeObserver(layout);
    observer.observe(node);
    observer.observe(measure);
    layout();
    return () => observer.disconnect();
  }, [onClearance,onClosedClearance]);

  const setPresentation = useCallback((next: number, velocity?: number) => {
    if (target.current !== next) {
      target.current = next;
      const focused = document.activeElement;
      restoreFocus.current = focused instanceof HTMLElement && tray.current?.contains(focused) === true && (next === 0 || focused.matches(":focus-visible"));
      setCollapsed(next === 0);
      onCollapsed(next === 0);
    } else if (velocity === undefined) {
      return;
    }
    const token=++morphRevision.current, revision=latestClose.current.pinRevision;
    const complete=()=>{if(next===0 && target.current===0 && morphRevision.current===token && revision===latestClose.current.pinRevision)latestClose.current.onClosed?.(revision);};
    if (!carouselNeedsSettle(progress.get(), next)) {
      progress.jump(next);complete();
      return;
    }
    animate(progress, next, reduced ? { duration: .085, onComplete:complete } : {
      onComplete:complete,
      type: "spring", ...carouselPresentationSpring(next, velocity),
      restDelta: .002, restSpeed: .04,
    });
  }, [onCollapsed, progress, reduced]);
  useLayoutEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    const control = collapsed ? toggle.current : tray.current?.querySelector<HTMLButtonElement>('button[aria-current="true"]');
    control?.focus({ preventScroll: true });
  }, [activeIndex, collapsed]);

  const settle = useCallback((index: number, velocity = 0, notify = true) => {
    const id = ids[index];
    if (!id) return;
    const token = ++railRevision.current;
    railTarget.current = index;
    railManual.current = notify;
    const complete = () => {
      if (token !== railRevision.current) return;
      focal.set(index);
      if (notify && synced.current.ids[synced.current.activeIndex] !== id) latestClose.current.onSelect(id);
    };
    if (reduced || !carouselNeedsSettle(position.get(), index)) {
      position.jump(index);
      complete();
      return;
    }
    animate(position, index, {
      type: "spring", ...MAP_RAIL_SPRING, velocity, restDelta: .002, restSpeed: .04,
      onComplete: complete,
    });
  }, [ids, reduced, position, focal, onSelect]);
  const place = useCallback((index: number) => {
    railRevision.current++;
    railTarget.current = index;
    railManual.current = false;
    focal.jump(index);
    position.jump(index);
  }, [position, focal]);
  const openRequested = useCallback((velocity?: number) => {
    const index = synced.current.activeIndex;
    if (progress.get() <= .04) place(index);
    else if (railTarget.current !== index) settle(index, 0, false);
    setPresentation(1, velocity);
  }, [progress, place, settle, setPresentation]);
  useLayoutEffect(() => {
    const previous = synced.current;
    const pin = previous.pinRevision !== pinRevision;
    const changed = previous.order !== order;
    if (!ids[activeIndex] || (!pin && previous.activeIndex === activeIndex && !changed)) return;
    synced.current = { activeIndex, ids, order, pinRevision };
    const vertical = dragging.current === "vertical";
    if (changed) {
      railRevision.current++;
      position.jump(carouselRebase(position.get(), previous.ids, ids, activeIndex));
      focal.jump(Math.round(position.get()));
      railTarget.current = -1;
    }
    if (pin) {
      dragging.current = null;
      openRequested(vertical ? 0 : undefined);
    } else if (!vertical && railTarget.current !== activeIndex) {
      if (progress.get() > .04) settle(activeIndex, 0, false);
      else place(activeIndex);
    }
  }, [activeIndex, ids, order, pinRevision, position, focal, progress, openRequested, settle, place]);
  useLayoutEffect(() => () => { railRevision.current++; morphRevision.current++;progress.stop(); position.stop(); }, [progress, position]);

  pointerCallbacks.current = {
    read: () => ({
      target: target.current, progress: progress.get(), position: position.get(),
      command: pinRevision,
      horizontal: target.current === 1 && progress.get() >= .985 && last > 0,
    }),
    start: drag => {
      dragging.current = drag.axis;
      railRevision.current++;
      if (drag.axis === "vertical") {
        morphRevision.current++;progress.stop();
        const index = clampCarousel(Math.round(position.get()), 0, last);
        focal.set(index);
        settle(index, 0, railManual.current);
      } else if (drag.axis === "horizontal") {
        position.stop();
        railTarget.current = -1;
        railManual.current = false;
      }
    },
    move: (drag, dx, dy) => {
      if (drag.axis === "vertical") progress.set(clampCarousel(drag.progress - dy / travel, 0, 1));
      if (drag.axis === "horizontal") {
        const page = clampCarousel(Math.round(drag.position), 0, last);
        position.set(clampCarousel(drag.position - dx / stride, Math.max(0, page - 1), Math.min(last, page + 1)));
      }
    },
    finish: (drag, vx, vy, cancelled) => {
      dragging.current = null;
      flushCatalogue();
      if (drag.axis === "vertical") {
        const velocity = -vy / travel;
        const next = cancelled ? drag.target : carouselReleaseTarget(drag, progress.get(), velocity, travel);
        if (next === 1 && !railManual.current) openRequested(velocity);
        else setPresentation(next, velocity);
      }
      if (drag.axis === "horizontal") {
        const velocity = clampCarousel(-vx / stride, -5, 5);
        const destination = Math.round(cancelled ? drag.position : position.get() + velocity * .12);
        const page = clampCarousel(Math.round(drag.position), 0, last);
        settle(clampCarousel(destination, Math.max(0, page - 1), Math.min(last, page + 1)), velocity);
      }
    },
  };
  useLayoutEffect(() => {
    if (tray.current) return attachMapCarouselPointer(tray.current, () => pointerCallbacks.current);
  }, []);

  function onKeys(event: KeyboardEvent) {
    if (event.defaultPrevented) return;
    if (!collapsed && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      focal.set(Math.round(position.get()));
      settle(focal.get(), 0, railManual.current);
      setPresentation(0);
      return;
    }
    if (collapsed || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const next = clampCarousel(activeIndex + (event.key === "ArrowRight" ? 1 : -1), 0, last);
    if (next !== activeIndex) {
      restoreFocus.current = true;
      settle(next);
    }
  }

  const presentation = useTransform(() => mapCardPresentation(progress.get(), cardWidth, dimensions.height, pillWidth, dimensions.pillHeight, !!reduced));
  const focalOffset = useTransform(() => (focal.get() - position.get()) * stride);
  const pillOpacity = useTransform(() => presentation.get().pillOpacity);
  const materialX = useTransform(() => (dimensions.width - presentation.get().width) / 2 + focalOffset.get());
  const materialWidth = useTransform(() => presentation.get().width);
  const materialHeight = useTransform(() => presentation.get().height);
  const materialRadius = useTransform(() => presentation.get().radius);
  const materialScale = useTransform(() => presentation.get().settleScale);
  const shadowOpacity = useTransform(() => presentation.get().shadowOpacity);
  const materialBorder = useTransform(() => `rgba(255,255,255,${.14 * (1 - presentation.get().artworkOpacity)})`);
  const materialClip = useTransform(() => iPhone
    ? `path("${continuousCornerPath(materialWidth.get(), materialHeight.get(), materialRadius.get())}")` : "none");
  const indexes = carouselRailWindow(events.length, clampCarousel(windowIndex, 0, last), activeIndex);

  return <div ref={tray} data-testid="map-events-tray" className={styles.tray} onKeyDown={onKeys}>
    <span ref={label} aria-hidden="true" className={styles.measure}><PillLabel count={count} /></span>
    <motion.div aria-hidden="true" className={styles.materialFrame}
      style={{ x: materialX, width: materialWidth, height: materialHeight, borderRadius: materialRadius, scale: materialScale, originY: 1 }}>
      <motion.div data-testid="map-carousel-shadow" className={styles.shadow} style={{ opacity: shadowOpacity }} />
      <motion.div className={styles.material} data-testid="map-carousel-material"
        style={{ borderRadius: materialRadius, clipPath: materialClip, borderColor: materialBorder }} />
    </motion.div>
    <div id="map-carousel-content" data-testid="map-events-carousel" className={styles.rail} aria-hidden={collapsed || undefined}>
      {dimensions.width > 0 && indexes.map(index => events[index] && <MapEventCard key={events[index]!.id}
        event={events[index]!} now={now} index={index} selected={index === activeIndex}
        onOpen={() => {
          if (target.current !== 1 || progress.get() < .9) return;
          const action = carouselCardTap(index, position.get(), railTarget.current);
          if (action === "select") settle(index);
          if (action === "open") onOpen(events[index]!);
        }}
        progress={progress} presentation={presentation} position={position} focal={focal} cardWidth={cardWidth} stride={stride} cardHeight={dimensions.height}
        iPhone={iPhone} collapsed={collapsed} label={t("events.viewEvent")} />)}
    </div>
    {dimensions.width > 0 && <motion.button ref={toggle} type="button" className={styles.handle} data-testid="map-carousel-toggle"
      aria-controls="map-carousel-content" aria-expanded={!collapsed} aria-label={`${t("eventMap.showEvents")}. ${count}`}
      aria-hidden={!collapsed || undefined} disabled={!collapsed}
      style={{ x: materialX, width: materialWidth, height: materialHeight }}
      onClick={() => { if (target.current === 0) openRequested(); }}>
      <motion.span className={styles.pillCopy} style={{ opacity: pillOpacity, width: pillWidth, height: dimensions.pillHeight }} aria-hidden="true"><PillLabel count={count} /></motion.span>
    </motion.button>}
    {!collapsed && <div className="sr-only">
      {activeIndex > 0 && <button type="button" tabIndex={-1} onClick={() => settle(activeIndex - 1)}>{t("discovery.previous")}</button>}
      {activeIndex < last && <button type="button" tabIndex={-1} onClick={() => settle(activeIndex + 1)}>{t("discovery.next")}</button>}
    </div>}
  </div>;
}

function PillLabel({ count }: { count: string }) {
  return <span className={styles.label}><Layers size={16} /><span>{count}</span><ChevronUp size={15} /></span>;
}

function MapEventCard({ event, now, index, selected, onOpen, progress, presentation, position, focal, cardWidth, stride, cardHeight, iPhone, collapsed, label }: {
  event: Event; now?:number; index: number; selected: boolean; onOpen: () => void;
  progress: MotionValue<number>; position: MotionValue<number>; focal: MotionValue<number>;
  presentation: MotionValue<ReturnType<typeof mapCardPresentation>>;
  cardWidth: number; stride: number; cardHeight: number;
  iPhone: boolean; collapsed: boolean; label: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const reveal = useTransform(progress, carouselNeighborReveal);
  const x = useTransform(() => (index - position.get()) * stride + Math.sign(index - focal.get()) * (1 - reveal.get()) * (MAP_CARD_PEEK + 6));
  const opacity = useTransform(() => index === focal.get() ? 1 : reveal.get());
  const width = useTransform(() => index === focal.get() ? presentation.get().width : cardWidth * presentation.get().scale);
  const height = useTransform(() => index === focal.get() ? presentation.get().height : cardHeight * presentation.get().scale);
  const borderRadius = useTransform(() => index === focal.get() ? presentation.get().radius : 21 * presentation.get().scale);
  const clipPath = useTransform(() => iPhone ? `path("${continuousCornerPath(width.get(), height.get(), borderRadius.get())}")` : "none");
  const rimPath = useTransform(() => iPhone ? continuousCornerPath(width.get() - 1, height.get() - 1, borderRadius.get() - .5) : "");
  const artworkOpacity = useTransform(() => presentation.get().artworkOpacity);
  const detailsOpacity = useTransform(() => presentation.get().detailsWithinArtwork);
  const neighborShadow = useTransform(() => index === focal.get() ? 0 : presentation.get().shadowOpacity);
  const scale = useTransform(() => index === focal.get() ? presentation.get().coverScale : presentation.get().scale);
  const settleScale = useTransform(() => index === focal.get() ? presentation.get().settleScale : 1);
  const date = `${formatEventDateShort(event.startTime)} · ${formatEventTime(event.startTime)}`;
  const location = event.locationName || event.city;
  return <motion.div className={styles.slot} style={{ x, opacity, width: cardWidth, height: cardHeight }}>
    <motion.div className={styles.shell} style={{ width, height, borderRadius, scale: settleScale, originY: 1 }}>
      <motion.div data-testid={`map-card-shadow-${event.id}`} className={styles.shadow} style={{ opacity: neighborShadow }} />
      <motion.div className={styles.mask} style={{ borderRadius, clipPath }}>
        <motion.span className={styles.content} data-testid={`map-card-content-${event.id}`} aria-hidden="true"
          style={{ opacity: artworkOpacity, scale, width: cardWidth, height: cardHeight, marginLeft: -cardWidth / 2 }}>
          <span className={styles.cover}>
            {event.bannerUrl && failedUrl !== event.bannerUrl && <Image key={event.bannerUrl} src={event.bannerUrl} alt="" fill sizes={`${cardWidth}px`} loading="eager"
              className={styles.image} draggable={false} onError={() => setFailedUrl(event.bannerUrl)} />}
          </span>
          <motion.span className={styles.copy} data-testid={`map-card-copy-${event.id}`} style={{ opacity: detailsOpacity }}>
            <strong className={styles.title}>{event.title}</strong>
            <span className={styles.date}>{isEventLive(event,now)&&<strong className={styles.live} data-testid="map-card-live">{'LIVE NOW \u00b7 '}</strong>}{date}</span>
            {location && <span className={styles.location}>{location}</span>}
          </motion.span>
        </motion.span>
        <button type="button" className={styles.card} data-testid={'map-event-card-' + event.id}
          aria-current={selected ? "true" : undefined} aria-hidden={collapsed || !selected || undefined}
          tabIndex={selected && !collapsed ? 0 : -1}
          aria-label={`${label}: ${event.title}. ${isEventLive(event,now)?"LIVE NOW. ":""}${date}. ${location || ""}`} onClick={onOpen} />
        {iPhone ? <motion.svg className={styles.curvedRim} width={width} height={height} aria-hidden="true" style={{ opacity: artworkOpacity }}>
          <motion.path d={rimPath} transform="translate(.5 .5)" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth={1} />
        </motion.svg> : <motion.span className={styles.rim} aria-hidden="true" style={{ opacity: artworkOpacity }} />}
      </motion.div>
    </motion.div>
  </motion.div>;
}
