"use client";

import { Bookmark, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useEventDetails } from "@/components/EventDetailsSheet";
import type { Event, User } from "@/core/DataProvider";
import { formatEventDateShort, formatEventTime } from "../dateFormat";
import type { Coordinates } from "@packages/app-core/events/types";
import { homeEventSoldOut } from "@packages/app-core/events/localHome";
import { homeShortcut, rememberNearby, sectionLabels, type HomeSection } from "./shortcuts";

export interface HomeEntry { event: Event; campaignId?: string }
export function HomePreview({ rail, city, coords, user, active, onMetric }: {
  rail: { kind: HomeSection; total: number; items: HomeEntry[] }; city: string; coords: Coordinates | null;
  user?: User; active: boolean; onMetric: (entry: HomeEntry, metric: "click" | "impression") => void;
}) {
  const { t } = useTranslation();
  const { kind, total, items } = rail;
  const scroll = useRef<HTMLDivElement>(null);
  const title = t(sectionLabels[kind]);
  return <section className="app-page-gutter mx-auto mt-6 max-w-7xl" data-home-section={kind}>
    <div className="mb-2 flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2>
      <Link href={homeShortcut(city, kind)} onClick={() => { if (kind === "nearby") rememberNearby(city, coords); }} className="flex min-h-11 items-center text-sm font-semibold text-primary">
        {t(total > items.length ? "common.seeAll" : "localHome.explore")}</Link>
    </div>
    {kind === "tonight" && <div className="mb-1 hidden justify-end gap-3 sm:flex">{[-1, 1].map(dir => <button key={dir} type="button" className="min-w-11 rounded-full bg-white/10 py-1" aria-label={t(dir < 0 ? "common.back" : "common.next") + " " + title} onClick={() => scroll.current?.scrollBy({left: dir * 520, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"})}>{dir < 0 ? "‹" : "›"}</button>)}</div>}
    <div ref={scroll} data-nav-scroll={kind === "tonight" ? "home-carousel:tonight:" + city : undefined} className={
      kind === "tonight" ? "flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 [scrollbar-width:none]" :
      kind === "nearby" ? "grid grid-cols-2 max-[18rem]:grid-cols-1 gap-3 sm:grid-cols-4" : "grid gap-1"}>
      {items.map(item => <PreviewCard key={item.event.id} item={item} kind={kind} active={active} user={user} onMetric={onMetric}/>)}
    </div>
  </section>;
}
function PreviewCard({ item, kind, active, user, onMetric }: { item: HomeEntry; kind: HomeSection; active: boolean; user?: User;
  onMetric: (entry: HomeEntry, metric: "click" | "impression") => void }) {
  const { t } = useTranslation();
  const { open } = useEventDetails();
  const ref = useRef<HTMLElement>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const { event } = item;
  const favorite = !!event.stats?.isFavorited;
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
  const row = kind === "live" || kind === "upcoming";
  return <article ref={ref} data-home-event={event.id} className={"relative min-w-0 " + (kind === "tonight" ? "w-[min(74%,16rem)] shrink-0 snap-start" : "")}>
    <button type="button" onClick={() => { if (active && !document.hidden) { onMetric(item, "click"); open(event); } }}
      className={"w-full rounded-2xl text-left focus-visible:outline-2 focus-visible:outline-primary " + (row ? "flex items-center gap-3 py-1 pr-12" : "block")}>
      <span className={"relative block overflow-hidden rounded-2xl bg-white/5 " + (row ? "size-[4.25rem] shrink-0" : kind === "nearby" ? "aspect-square" : "aspect-[4/3]")}>
        <Image src={event.bannerUrl || "/party-event.webp"} fill sizes={row ? "68px" : "(min-width: 760px) 260px, 50vw"} alt="" className="object-cover"/>
      </span>
      <span className={"block min-w-0 " + (row ? "" : "pt-2")}>
        <span className="block text-xs font-medium text-white/65">{kind === "live" ? t("common.liveNow") + " · " : ""}{formatEventDateShort(event.startTime)} · {formatEventTime(event.startTime)}</span>
        <span className="mt-1 line-clamp-2 font-semibold leading-tight">{event.title}</span>
        <span className="mt-1 flex items-center gap-1 text-xs text-white/65"><MapPin size={13} className="shrink-0"/><span className="truncate">{event.locationName || t("events.locationUnknown")}</span></span>
        {item.campaignId && <span className="text-xs font-medium text-primary">{t("promotions.sponsored")}</span>}
        {homeEventSoldOut(event, Date.now()) && <span className="block text-xs font-medium">{t("checkout.soldOut")}</span>}
      </span>
    </button>
    <button type="button" disabled={saving} aria-label={t(favorite ? "eventSheet.removeFavorite" : "eventSheet.addFavorite")} aria-pressed={favorite} onClick={toggle}
      className={"absolute right-1 grid size-11 place-items-center rounded-full " + (row ? "top-1/2 -translate-y-1/2" : "top-1 bg-black/60")}>
      <Bookmark size={18} className={favorite ? "fill-primary text-primary" : ""}/>
    </button>
    {failed && <p role="alert" className="text-xs text-primary">{t("toast.saveFailed")}</p>}
  </article>;
}

