"use client";

import { isEventLive } from '@packages/app-core/events/live';
import { Bookmark, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useEventDetails } from "@/components/EventDetailsSheet";
import { EventCard } from "@/components/EventCard";
import type { Event, User } from "@/core/DataProvider";
import { formatEventDateShort, formatEventTime } from "../dateFormat";
import { EventBrowseCard, eventBrowseGrid } from "../components/EventBrowseCard";
import type { Coordinates } from "@packages/app-core/events/types";
import { homeEventSoldOut, type buildLocalHome } from "@packages/app-core/events/localHome";
import { homeShortcut, rememberNearby, sectionLabels } from "./shortcuts";

type Rail = ReturnType<typeof buildLocalHome<Event>>["rails"][number];
type HomeEntry = Rail["items"][number];
type Metric = (entry: Pick<HomeEntry, "event" | "campaignId">, metric: "click" | "impression") => void;

export function HomePreview({ rail, city, coords, user, active, now, favorites, onMetric }: {
  rail: Rail; city: string; coords: Coordinates | null; user?: User; now: number;
  favorites: ReadonlySet<string>; active: boolean; onMetric: Metric;
}) {
  const { t } = useTranslation();
  const { kind, items } = rail;
  const layout = kind === "nearby" ? "grid" : items.length === 1 ? "wide" : "slider";
  const carousel = layout === "slider";
  const placement = items[0].placement;
  const scroll = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);
  useEffect(() => {
    const track = scroll.current;
    if (!carousel || !track) return;
    const measure = () => setCanScroll(track.scrollWidth > track.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [carousel, items.length]);
  const title = t(sectionLabels[kind]);
  return <section className="app-page-gutter mx-auto mt-6 max-w-7xl" data-home-section={kind} data-layout={layout}>
    <div className="mb-2 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2>
      <div className="flex items-center gap-3">
        {carousel && canScroll && <div className="hidden gap-1 sm:flex">
          {[-1, 1].map(dir => <button key={dir} type="button" className="min-w-11 rounded-full bg-white/10 py-1"
            aria-label={t(dir < 0 ? "common.back" : "common.next") + " " + title}
            onClick={() => scroll.current?.scrollBy({left: dir * 520, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"})}>
            {dir < 0 ? "‹" : "›"}
          </button>)}
        </div>}
        <Link href={homeShortcut(city, kind === "tonight" ? "homeTonight" : kind)} onClick={() => { if (kind === "nearby") rememberNearby(city, coords); }} className="flex min-h-11 items-center text-sm font-semibold text-primary">
          {t("common.seeAll")}</Link>
      </div>
    </div>
    <div ref={scroll} data-nav-scroll={carousel ? "home-carousel:" + placement + ":" + city : undefined} className={
      carousel ? "flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" :
      layout === "grid" ? eventBrowseGrid : ""}>
      {items.map(item => <PreviewCard key={item.event.id} item={item} layout={layout} active={active} user={user}
        now={now} favorite={favorites.has(item.event.id)} onMetric={onMetric}/>)}
    </div>
  </section>;
}
function PreviewCard({ item, layout, active, user, now, favorite, onMetric }: {
  item: HomeEntry; layout: "wide" | "slider" | "grid"; active: boolean; user?: User; now: number; favorite: boolean; onMetric: Metric;
}) {
  const { t, i18n } = useTranslation();
  const { open } = useEventDetails();
  const ref = useRef<HTMLElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { event } = item;
  useEffect(() => {
    if (!active || !item.campaignId || !ref.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (document.hidden || !entry?.isIntersecting || entry.intersectionRatio < .4) return;
      onMetric(item, "impression");
    }, { threshold: [.4] });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [active, item, onMetric]);
  const toggle = async () => {
    if (!user) { toast.info(t("toast.signInToSave")); return; }
    if (saving) return;
    setSaving(true); setFailed(false);
    try { await user.setEventFavorite(event.id, !favorite); }
    catch { setFailed(true); } finally { setSaving(false); }
  };
  const wide = layout === "wide";
  const live = isEventLive(event,now);
  const date = formatEventDateShort(event.startTime) + " · " + formatEventTime(event.startTime);
  const distance = item.distanceKm == null ? null : new Intl.NumberFormat(i18n.language, {
    style: "unit", unit: item.distanceKm < 1 ? "meter" : "kilometer", unitDisplay: "short", maximumFractionDigits: item.distanceKm < 1 ? 0 : 1,
  }).format(item.distanceKm < 1 ? item.distanceKm * 1000 : item.distanceKm);
  return <article ref={ref} data-home-event={event.id} data-source={item.source} data-placement={item.placement} data-campaign={item.campaignId}
    className={"relative min-w-0 " + (layout === "slider" ? "shrink-0 snap-start" : wide ? "rounded-2xl bg-white/[.045] supports-[-webkit-touch-callout:none]:[corner-shape:superellipse(1.5)]" : "")}>
    {layout === "slider" ? <EventCard event={event} live={live} promoted={!!item.campaignId} soldOut={homeEventSoldOut(event, now)}
      bookmarked={favorite} bookmarkDisabled={saving} onBookmark={toggle} onOpen={() => onMetric(item, "click")} /> :
    layout === "grid" ? <EventBrowseCard event={event.isLive === live ? event : { ...event, isLive: live }}
      promoted={!!item.campaignId} distanceLabel={distance ?? undefined} userLocation={null}
      soldOut={homeEventSoldOut(event, now)} onOpen={() => onMetric(item, "click")} /> :
    <button type="button" onClick={() => { onMetric(item, "click"); open(event); }}
      className={"w-full rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-primary " + (wide ? "grid min-h-36 grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-stretch overflow-hidden supports-[-webkit-touch-callout:none]:[corner-shape:superellipse(1.5)]" : "block")}>
      <span className={"relative block overflow-hidden bg-white/5 " + (wide ? "" : "aspect-[4/3] rounded-2xl")}>
        <Image src={event.bannerUrl || "/party-event.webp"} fill sizes={wide ? "(min-width: 1280px) 420px, 32vw" : "(min-width: 760px) 260px, 50vw"} alt="" className="object-cover"/>
      </span>
      <span className={"min-w-0 " + (wide ? "flex flex-col justify-center gap-1.5 py-4 pl-3 pr-12 sm:px-5 sm:pr-14" : "block pt-2")}>
        <span className={"block text-xs font-medium text-white/65 " + (wide ? "order-2" : "")}>{live ? t("common.liveNow") + " · " : ""}{date}</span>
        <span className={wide ? "order-1 break-words text-base font-semibold leading-tight" : "mt-1 line-clamp-2 font-semibold leading-tight"}>{event.title}</span>
        <span className={"flex items-start gap-1 text-xs text-white/65 " + (wide ? "order-3" : "mt-1")}>
          <MapPin size={13} className="mt-px shrink-0"/><span className={wide || distance ? "break-words" : "truncate"}>{event.locationName || t("events.locationUnknown")}{distance && " · " + distance}</span>
        </span>
        {item.campaignId && <span className="order-4 text-xs font-medium text-primary">{t("promotions.sponsored")}</span>}
        {homeEventSoldOut(event, now) && <span className="order-5 block text-xs font-medium">{t("checkout.soldOut")}</span>}
      </span>
    </button>}
    {layout !== "slider" && <button type="button" disabled={saving} aria-label={t(favorite ? "eventSheet.removeFavorite" : "eventSheet.addFavorite")} aria-pressed={favorite} onClick={toggle}
      className={"absolute grid size-11 place-items-center rounded-full " + (layout === "grid" ? "bottom-0 right-0 sm:bottom-auto sm:right-2.5 sm:top-2.5 sm:bg-black/60" : "right-1 top-1/2 -translate-y-1/2")}>
      <Bookmark size={18} className={favorite ? "fill-primary text-primary" : ""}/>
    </button>}
    {failed && <p role="alert" className="text-xs text-primary">{t("toast.saveFailed")}</p>}
  </article>;
}

