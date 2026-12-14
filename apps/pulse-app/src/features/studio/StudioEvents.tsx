"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CircleX, ChevronRight, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { isDashboardEventLive } from "@packages/app-core/events/dashboardFeatured";
import { studioDateParts, studioOverview } from "@packages/app-core/studio/flow";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import {
  changeStudioFilter, filterStudioEvents, parseStudioEventFilter, studioEventFilterGroups, studioFilterSelection,
  type StudioEventsTab, type StudioFilterValues,
} from "@packages/app-core/studio/filters";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { ModalFrame } from "@/components/ui/ModalFrame";
import type { Event, User } from "@/core/DataProvider";
import { formatEventDateShort } from "@/features/events/dateFormat";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { manageLink, numberText } from "./edition";
import { readOperations } from "./useOperations";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { useStudioDesktop } from "./useStudioDesktop";
import table from "./catalog.module.css";
import s from "./events.module.css";

type ListState = { query: string; values: StudioFilterValues; searching: boolean };
type Catalog = { tab: StudioEventsTab; states: Partial<Record<StudioEventsTab, ListState>> };
const saved = new WeakMap<User, Catalog>();
const createHref = "/studio/editor?from=studio-events";

export function StudioEvents() {
  const desktop = useStudioDesktop();
  const params = useSearchParams();
  const router = useRouter();
  const { t, i18n } = useTranslation("studio");
  const { user, events, now } = useStudio();
  const [catalog, setCatalog] = useState<Catalog>(() => {
    const requested = params.get("filter");
    const previous = saved.get(user);
    const query = params.get("q") || "";
    if (!requested && !query && previous) return previous;
    const { tab, values } = parseStudioEventFilter(requested);
    return { tab, states: { ...previous?.states, [tab]: { values, query, searching: !!query } } };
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
    if (panel && bounds) {
      panel.style.setProperty("--anchor", bounds.bottom + (desktop ? 8 : 10) + "px");
      if (desktop) panel.style.right = Math.max(12, innerWidth - bounds.right) + "px";
    }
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
  useStudioScroll(user.properties.id, "studio-events-" + tab, true, desktop && !params.has("filter") && !params.has("q"));
  useEffect(() => {
    // The catalogue restores drilldowns itself. Popping the filters layer must
    // not undo the scroll to the first result when new filters are applied.
    const previous = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => { history.scrollRestoration = previous; };
  }, []);
  useEffect(() => { saved.set(user, catalog); }, [user, catalog]);
  const change = (patch: Partial<ListState>) => {
    setCatalog({ tab, states: { ...states, [tab]: { query, values, searching, ...patch } } });
    if (patch.values || patch.query !== undefined && patch.query !== query) window.scrollTo({ top: 0, behavior: "instant" });
  };
  const close = () => setDraft(undefined);
  const search = () => { flushSync(() => change({ searching: true })); input.current?.focus(); };
  const cancel = () => { input.current?.blur(); change({ searching: false, query: "" }); };
  const active = query.trim() || selected.length > 0;
  const row = (event: Event) => <Link key={event.id} href={desktop && tab === "drafts" ? "/studio/editor?eventId=" + encodeURIComponent(event.id) + "&from=studio-events" : manageLink(event.id, "studio-events")}
    data-studio-drilldown="" className={s.row}>
    {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
    <div><strong>{event.title}</strong><p>{eventLabel(event, true)}</p>
      {tab === "drafts" && event.updatedAt && <small>{t("edited")} {formatEventDateShort(event.updatedAt)}</small>}
      {tab === "past" && <small>{numberText(studioEventMetrics(event).sold, i18n.language)} {t("tickets")}</small>}
    </div>
    <ChevronRight size={18} />
  </Link>;
  return <main className={s.page} data-catalog-wide={desktop || undefined} data-testid="studio-catalog" data-searching={searching}>
    <header className={s.toolbar}>
      <h1>{t("events")}</h1>
      <div className={s.search}><Search size={20} aria-hidden />
        <input ref={input} placeholder={t("findEvent")} aria-label={t("findEvent")} type="search" value={query} enterKeyHint="search"
          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") cancel(); }}
          onChange={e => change({ query: e.target.value })} />
        {query && <button type="button" data-testid="studio-clear-search" aria-label={t("clear")} onClick={() => { change({ query: "" }); input.current?.focus(); }}><CircleX size={18} /></button>}
        <button type="button" className={s.find} data-testid="studio-open-search" aria-label={t("findEvent")} onClick={search} />
      </div>
      <button ref={anchor} type="button" className={s.filters} aria-label={t("filters") + " · " + selected.length} data-testid="studio-filters"
        aria-haspopup="dialog" aria-expanded={!!draft} onClick={() => { input.current?.blur(); setDraft(values); }}>
        <SlidersHorizontal size={20} />{!!selected.length && <span>{selected.length}</span>}
      </button>
      <button type="button" className={s.toggle} aria-label={searching ? t("closeSearch") : t("create")}
        data-testid={searching ? "studio-close-search" : "studio-create"} onClick={() => searching ? cancel() : router.push(createHref)}>
        <Plus size={21} />
      </button>
      <Link href={createHref} aria-label={t("create")} className={s.create}><Plus /><span>{t("create")}</span></Link>
      <div className={s.tabs}>
        {(["active", "drafts", "past"] as const).map(value => <button key={value} type="button"
          data-testid={"catalog-" + value} aria-pressed={tab === value}
          onClick={() => { setCatalog({ tab: value, states }); window.scrollTo(0, 0); }}>{t(value === "past" ? "pastTab" : value)}</button>)}
      </div>
    </header>
    {(!!selected.length || !desktop && !searching && !!query) && <div className={s.chips}>
      {!desktop && !searching && query && <button type="button" onClick={() => change({ query: "" })}>{query} <X size={15} /></button>}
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
    </div> : desktop && tab === "active" ? <>
      {live.map(item => <Poster wide key={item.id} event={item} live />)}
      {!!upcoming.length && <section className={table.next}>
        <h2>{t("upNextTitle")}</h2>
        <div className={table.grid}>
          <div className={table.head}>
            <span>{i18n.language.startsWith("ro") ? "Eveniment" : "Event"}</span>
            <span>{i18n.language.startsWith("ro") ? "Data și ora" : "Date & time"}</span>
            <span>{t("sold")}</span>
            <span>{i18n.language.startsWith("ro") ? "Încasări" : "Revenue"}</span>
          </div>
          {upcoming.map(event => <Poster key={event.id} wide event={event} live={false}/>)}
        </div>
      </section>}
    </> : tab === "active" ? <div className={s.posters}>
      {live.map(item => <Poster key={item.id} event={item} live />)}
      {!!upcoming.length && <section className={s.schedule}>
        <h2>{t("upNextTitle")}</h2>
        {upcoming.map(item => <Poster key={item.id} event={item} live={false} />)}
      </section>}
    </div> : <section className={s.rows}>
      <h2>{t(tab === "drafts" ? "edit" : "past")}</h2>
      {filtered.map(row)}
      {tab === "drafts" && <Link className={s.add} href={createHref}><Plus size={19} />{t("create")}</Link>}
    </section>}
    {draft && <ModalFrame open onClose={close} label={t("filters")} sheet preservePageScroll className={s.sheet}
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

function Poster({ event, live, wide }: { event: Event; live: boolean; wide?: boolean }) {
  const { t, i18n } = useTranslation("studio");
  const { user } = useStudio();
  const details = useCachedClientQuery(live ? "studio:operations:" + user.properties.id + ":" + user.properties.role + ":" + event.id : null,
    () => readOperations(event.id), undefined, { staleTimeMs: 15000 });
  const data = details.refreshError ? undefined : details.data;
  const { sold, scanned, capacity, revenue } = studioOverview(event, data);
  const { day, month, time } = studioDateParts(event.startTime, i18n.language);
  const date = [day + " " + month, time].filter(Boolean).join(" · ");
  if (wide) {
    const photo = event.bannerUrl ? <img src={event.bannerUrl} alt=""/> : <span className={table.blank}/>;
    const sales = numberText(sold, i18n.language) + (capacity != null ? " / " + numberText(capacity, i18n.language) : "");
    const amount = revenue != null ? numberText(revenue, i18n.language) + " RON" : "—";
    return <Link href={manageLink(event.id, "studio-events")} data-studio-drilldown="" className={live ? table.live : table.row} data-testid={"poster-" + event.id}>
      <div className={table.event}>{photo}
        <div>
          {live && <span className={table.status}>{t("liveShort")}</span>}
          <strong>{event.title}</strong>
          <p>{event.locationName || event.city}{live ? "　·　" + date : event.status === "scheduled" ? " · " + t("scheduled") : ""}</p>
        </div>
      </div>
      {!live && <time dateTime={event.startTime}>{date}</time>}
      {event.externalTicketUrl ? <span className={table.external}>{t("external")}</span> : <>
        <div className={table.amount}>
          {live && <small>{t("sold")}</small>}
          {sales}
          {!live && capacity != null && capacity > 0 && sold != null && <progress aria-label={t("sold")} value={sold} max={capacity}/>}
        </div>
        {live && <div className={table.amount}><small>{t("checked")}</small>{numberText(scanned, i18n.language)}</div>}
        <div className={table.amount}>{live && <small>{i18n.language.startsWith("ro") ? "Încasări" : "Revenue"}</small>}{amount}</div>
      </>}
      <ChevronRight size={16} aria-hidden />
    </Link>;
  }
  return <Link href={manageLink(event.id, "studio-events")} data-studio-drilldown="" data-live={live}
    className={s.poster} data-testid={"poster-" + event.id}>
    {event.bannerUrl ? <img src={event.bannerUrl} alt="" /> : <span className={s.blank} />}
    <div className={s.top}><span>{t(live ? "liveShort" : event.status === "scheduled" ? "scheduled" : "upcoming")}</span><time>{date}</time></div>
    <div className={s.name}><h3>{event.title}</h3><p>{event.locationName || event.city}<span>　·　{live ? date : time}</span></p></div>
    {!live && <time className={s.day} dateTime={event.startTime}>{day}<small>{month}</small></time>}
    {event.externalTicketUrl ? <p>{t("external")}</p> : <div className={s.totals}>
      <div><span>{numberText(sold, i18n.language)} {capacity != null && "/ " + numberText(capacity, i18n.language)} {t("soldShort")}</span>
        {live && scanned != null && <span className={s.scanned}>{scanned} {t("checkLabel")}</span>}
      </div>
      {sold != null && !!capacity && <progress aria-label={t("sold")} value={sold} max={capacity} />}
    </div>}
    {!event.externalTicketUrl && <span className={s.revenue}>{revenue != null ? numberText(revenue, i18n.language) + " RON" : "—"}</span>}
    <ChevronRight className={s.arrow} size={16} aria-hidden />
  </Link>;
}
