"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { isDashboardEventLive } from "@packages/app-core/events/dashboardFeatured";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import {
  changeStudioFilter, filterStudioEvents, parseStudioEventFilter, studioEventFilterGroups, studioFilterSelection,
  type StudioEventsTab, type StudioFilterValues,
} from "@packages/app-core/studio/filters";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { ModalFrame } from "@/components/ui/ModalFrame";
import type { Event, User } from "@/core/DataProvider";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { manageLink, numberText } from "./edition";
import { readOperations } from "./useOperations";
import { eventLabel, useStudio } from "./StudioWorkspace";
import s from "./events.module.css";

type ListState = { query: string; values: StudioFilterValues; searching: boolean };
type Catalog = { tab: StudioEventsTab; states: Partial<Record<StudioEventsTab, ListState>> };
const saved = new WeakMap<User, Catalog>();
const createHref = "/studio/editor?from=studio-events";

export function StudioEvents() {
  const params = useSearchParams();
  const { t, i18n } = useTranslation("studio");
  const { user, events, now } = useStudio();
  const [catalog, setCatalog] = useState<Catalog>(() => {
    const requested = params.get("filter");
    const previous = saved.get(user);
    if (!requested && previous) return previous;
    const { tab, values } = parseStudioEventFilter(requested);
    return { tab, states: { ...previous?.states, [tab]: { values, query: "", searching: false } } };
  });
  const { tab, states } = catalog;
  const { values, query, searching } = states[tab] ?? { values: {}, query: "", searching: false };
  const [draft, setDraft] = useState<StudioFilterValues>();
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const drag = useRef<number | null>(null);
  const placePanel = () => {
    const panel = document.querySelector<HTMLElement>("dialog." + CSS.escape(s.sheet));
    const bounds = anchor.current?.getBoundingClientRect();
    if (panel && bounds) panel.style.setProperty("--anchor", bounds.bottom + 10 + "px");
  };
  useEffect(() => {
    if (!draft) return;
    window.addEventListener("resize", placePanel);
    return () => window.removeEventListener("resize", placePanel);
  }, [draft]);
  const groups = studioEventFilterGroups(tab, i18n.language, events);
  const selected = studioFilterSelection(groups, values);
  const filtered = filterStudioEvents(events, tab, query, values, now);
  const count = draft ? filterStudioEvents(events, tab, query, draft, now).length : 0;
  const isLive = (event: Event) => isDashboardEventLive(event, now);
  const live = filtered.filter(isLive);
  const upcoming = filtered.filter(row => !isLive(row));
  useStudioScroll(user.properties.id, "studio-events-" + tab, true);
  useEffect(() => { saved.set(user, catalog); }, [user, catalog]);
  const change = (patch: Partial<ListState>) => {
    setCatalog({ tab, states: { ...states, [tab]: { query, values, searching, ...patch } } });
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const close = () => setDraft(undefined);
  const search = () => { change({ searching: true }); requestAnimationFrame(() => input.current?.focus()); };
  const active = query.trim() || selected.length > 0;
  const row = (event: Event) => <Link key={event.id} href={manageLink(event.id, "studio-events")}
    data-studio-drilldown="" className={s.row}>
    {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
    <div><strong>{event.title}</strong><p>{eventLabel(event, true)}</p>
      {tab === "drafts" && event.updatedAt && <small>{t("edited")} {formatEventDateShort(event.updatedAt)}</small>}
      {tab === "past" && <small>{numberText(studioEventMetrics(event).sold, i18n.language)} {t("tickets")}</small>}
    </div>
    <ChevronRight size={18} />
  </Link>;
  return <main className={s.page} data-testid="studio-catalog" data-searching={searching}>
    <header className={s.toolbar}>
      {searching && <button className={s.leave} type="button" onClick={() => change({ searching: false })} aria-label={t("back")}><ChevronLeft /></button>}
      <h1>{t("events")}</h1>
      <label className={s.search}><Search size={20} aria-hidden />
        <input ref={input} placeholder={t("findEvent")} aria-label={t("findEvent")} type="search" value={query} enterKeyHint="search"
          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onChange={e => change({ query: e.target.value })} />
        {query && <button type="button" aria-label={t("clear")} onClick={() => { change({ query: "" }); input.current?.focus(); }}><X size={17} /></button>}
      </label>
      <button ref={anchor} type="button" className={s.filters} aria-label={t("filters") + " · " + selected.length} data-testid="studio-filters"
        aria-haspopup="dialog" aria-expanded={!!draft} onClick={() => { input.current?.blur(); setDraft(values); }}>
        <SlidersHorizontal size={20} />{!!selected.length && <span>{selected.length}</span>}
      </button>
      <button type="button" aria-label={t("findEvent")} onClick={search} className={s.find}><Search size={20} /></button>
      <Link href={createHref} aria-label={t("create")} className={s.create}><Plus /><span>{t("create")}</span></Link>
      <div className={s.tabs}>
        {(["active", "drafts", "past"] as const).map(value => <button key={value} type="button"
          data-testid={"catalog-" + value} aria-pressed={tab === value}
          onClick={() => { setCatalog({ tab: value, states }); window.scrollTo(0, 0); }}>{t(value === "past" ? "pastTab" : value)}</button>)}
      </div>
    </header>
    {active && <div className={s.chips}>
      {!searching && query && <button type="button" onClick={() => change({ query: "" })}>{query} <X size={15} /></button>}
      {selected.map(({ key, label }) => <button type="button" key={key} onClick={() => change({ values: changeStudioFilter(values, key, "") })}>
        {label} <X size={15} />
      </button>)}
      {!!selected.length && <button type="button" onClick={() => change({ values: {} })}>{t("clearAll")}</button>}
      <span>{t(filtered.length === 1 ? "oneEvent" : "results", { count: filtered.length })}</span>
    </div>}
    {!filtered.length ? <div className={s.empty}>
      <h2>{t(active ? "noResults" : "noEvents")}</h2>
      {active ? <button type="button" onClick={() => change({ query: "", values: {} })}>{t("reset")}</button> :
        <Link href={createHref}>{t("create")}</Link>}
    </div> : tab === "active" ? <div className={s.posters}>
      {live.map(item => <Poster key={item.id} event={item} live />)}
      {!!upcoming.length && <h2>{t("coming")}</h2>}
      {upcoming.map(item => <Poster key={item.id} event={item} live={false} />)}
    </div> : <section className={s.rows}>
      <h2>{t(tab === "drafts" ? "edit" : "past")}</h2>
      {filtered.map(row)}
      {tab === "drafts" && <Link className={s.add} href={createHref}><Plus size={19} />{t("create")}</Link>}
    </section>}
    {draft && <ModalFrame open onClose={close} label={t("filters")} sheet className={s.sheet}
      onPresented={placePanel}>
      <div className={s.handle} onPointerDown={e => { drag.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); }}
        onPointerUp={e => { if (drag.current !== null && e.clientY - drag.current > 50) close(); drag.current = null; }} />
      <header>
        <button type="button" aria-label={t("back")} onClick={close}><X size={20} /></button>
        <h2>{t("filters")}<small>{t(tab === "active" ? "events" : tab)}</small></h2>
        <button type="button" onClick={() => setDraft({})}>{t("reset")}</button>
      </header>
      <div className={s.groups}>
        {groups.map(group => <fieldset key={group.key}>
          <legend>{group.label}</legend>
          <div>{group.options.map(option => <button type="button" key={option.value}
            data-testid={"option-" + group.key + "-" + option.value} aria-pressed={(draft[group.key] || "") === option.value}
            onClick={() => setDraft(changeStudioFilter(draft, group.key, option.value))}>{option.label}</button>)}</div>
        </fieldset>)}
      </div>
      <footer><button type="button" data-testid="studio-filter-apply" disabled={!count} onClick={() => { change({ values: draft }); close(); }}>
        {count ? t(count === 1 ? "showOne" : "showEvents", { count }) : t("noResults")}
      </button></footer>
    </ModalFrame>}
  </main>;
}

function Poster({ event, live }: { event: Event; live: boolean }) {
  const { t, i18n } = useTranslation("studio");
  const { user } = useStudio();
  const stats = studioEventMetrics(event);
  const details = useCachedClientQuery(live ? "studio:operations:" + user.properties.id + ":" + user.properties.role + ":" + event.id : null,
    () => readOperations(event.id), undefined, { staleTimeMs: 15000 });
  const data = details.refreshError ? undefined : details.data;
  const sold = data?.totalTicketsSold ?? stats.sold;
  const scans = data?.scans.totalScanned ?? stats.scanned;
  const friends = data?.social.attributedTickets;
  const date = formatEventDateShort(event.startTime) + " · " + formatEventTime(event.startTime);
  return <Link href={manageLink(event.id, "studio-events")} data-studio-drilldown="" data-live={live}
    className={s.poster} data-testid={"poster-" + event.id}>
    {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
    <div className={s.top}><span>{t(live ? "liveShort" : event.status === "scheduled" ? "scheduled" : "upcoming")}</span>{date}</div>
    <div className={s.name}><h3>{event.title}</h3><p><span>{date}　·　</span>{event.locationName}</p></div>
    {event.externalTicketUrl ? <p>{t("external")}</p> : <div className={s.totals}>
      <div><span>{numberText(sold, i18n.language)} {stats.capacity != null && "/ " + stats.capacity} {t("soldShort")}</span>
        {live && scans != null && <span>{scans} {t("admittedShort")}</span>}
        {live ? friends != null && <span>{t("via", { count: friends })}</span> :
          stats.revenue != null && <span>{numberText(stats.revenue, i18n.language)} RON</span>}
      </div>
      {sold != null && !!stats.capacity && <progress aria-label={t("sold")} value={sold} max={stats.capacity} />}
    </div>}
  </Link>;
}
