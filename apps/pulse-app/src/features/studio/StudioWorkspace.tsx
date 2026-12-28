"use client";

import { createContext, Suspense, useContext, useEffect, useMemo, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { BottomNavSurface } from "@/components/BottomNav";
import { BackLink } from "@/components/BackLink";
import { StudioEventImage } from "./StudioEventImage";
import { scrollClientPageToTop } from "@/components/ClientNavigation";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, Check, ChevronDown, ChevronLeft, CircleUserRound, Home, LayoutDashboard, Mail, Ticket, Megaphone, ReceiptText, Settings, ScanLine, Shirt, UsersRound, Wallet } from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import { studioEdition, studioFlowTabs, studioMobileTabs, studioHome } from "@packages/app-core/studio/flow";
import { PillTabs } from "@/components/ui/PillTabs";
import { overviewInterval } from "@packages/app-core/dashboard/polling";
import { type Event, type User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useDashboardClock } from "@/features/events/useDashboardClock";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { phoneTabs, type PhoneTab } from "@packages/app-core/studio/phoneEvent";
import { type EditionPage, editionPage, studioWorkspace, workspaceOptions, type WorkspacePage } from "@packages/app-core/studio/workspace";
import { editionOrigin, deskLink, entryLink, manageLink, reportLink } from "./edition";
import { stripeGuidePath, studioAccountLink, studioFinancialSection } from "./studioAccountLink";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import { StudioChoice } from "./StudioChoice";
import { StudioShift } from "./StudioShift";
import { useStudioDesktop } from "./useStudioDesktop";
import s from "./workspace.module.css";

const destinations = {
  home: { href: "/studio", icon: Home },
  events: { href: "/studio/events", icon: CalendarDays },
  scan: { href: "/studio/scan", icon: ScanLine },
  studio: { href: "/studio/account", icon: CircleUserRound },
};

type Workspace = ReturnType<typeof studioHome<Event>> & {
  user: User;
  workspaceEvent?: Event;
  events: readonly Event[];
  now: number;
  openSwitcher: () => void;
  choose: (eventId: string) => void;
  savedEvent: (event: Event) => void;
  removedEvent: (eventId: string) => void;
};

const Context = createContext<Workspace | null>(null);
export function useStudio() {
  const value = useContext(Context);
  if (!value) throw new Error("STUDIO_WORKSPACE_MISSING");
  return value;
}

export function StudioWorkspace({ children }: { children: ReactNode }) {
  const { user, isOrganizer } = useDataProvider();
  const path = usePathname();
  const wide = useStudioDesktop();
  if (!user) return null;
  if (path === "/studio/scan" && !wide && isOrganizer) return <div className={s.root} style={{ paddingBottom: 0 }}>{children}</div>;
  return <Suspense fallback={<RequestProgress />}><WorkspaceRoute user={user} organizer={isOrganizer}>{children}</WorkspaceRoute></Suspense>;
}

function WorkspaceRoute({ user, organizer, children }: { user:User; organizer:boolean; children:ReactNode }) {
  const params = useSearchParams();
  const path = usePathname();
  const station = path === "/studio/desk" || path === "/studio/scan";
  if (!organizer && station && params.get("eventId")) {
    return <div className={s.root} style={{ paddingBottom: 0 }}>{children}</div>;
  }
  const desk = organizer && (path === "/studio" && params.get("station") === "desk" ||
    path === "/studio/desk" && !params.get("eventId"));
  if (!organizer || desk) return <div className={s.root} style={{ paddingBottom: 0 }}>
    <StudioShift key={user.properties.id} user={user} deskOnly={desk}/>
  </div>;
  return <OrganizerWorkspace key={user.properties.id + ":" + user.properties.role} user={user}>{children}</OrganizerWorkspace>;
}

function OrganizerWorkspace({ user, children }: { user: User; children: ReactNode }) {
  const { t, i18n } = useTranslation("studio");
  const path = usePathname();
  const params = useSearchParams();
  const wide = useStudioDesktop();
  const router = useRouter();
  const legacyId = params.get("eventId");
  const social = path === "/studio/report" && params.get("view") === "social";
  const legacy = wide && legacyId && (social || path === "/studio/manage");
  useEffect(() => {
    if (!legacy || !legacyId) return;
    const target = new URLSearchParams({ eventId: legacyId });
    const section = social ? "social" : params.get("section");
    if (section) target.set("section", section);
    if (params.get("from") === "studio-events") target.set("from", "studio-events");
    router.replace("/studio/event?" + target, { scroll: false });
  }, [legacy, legacyId, params, router, social]);
  const id = user.properties.id;
  const key = "studio:live:" + user.properties.role + ":" + id;
  const [selected, setSelected] = useState(() => {
    try { return sessionStorage.getItem(key) ?? undefined; } catch { return undefined; }
  });
  const [remembered, remember] = useState<string>();
  const workspaceKey = key + ":workspace";
  useEffect(() => {
    try { remember(sessionStorage.getItem(workspaceKey) ?? undefined); } catch { /* Memory only. */ }
  }, [workspaceKey]);
  const [switching, setSwitching] = useState(false);
  const query = useCachedClientQuery<Event[]>(
    "studio:events:" + user.properties.role + ":" + id,
    () => ApiClient.instance.get("/dashboard/events", { cache: "no-store" }), [],
  );
  const { data: events, retryResult } = query;
  const now = useDashboardClock(events);
  const interval = overviewInterval(events, now);
  const financial = studioFinancialSection(path);
  const stripe = financial === "finance" && (path === stripeGuidePath || params.get("view") === "stripe" || params.has("stripe"));
  const scopedFinance = financial === "finance" && !!legacyId && !stripe && params.get("view") !== "invoices";
  const fromFinance = ((financial === "invoicing" || financial === "purchases") && params.get("from") === "finance")
    || (financial === "finance" && ["invoices", "revenue", "refunds"].includes(params.get("view") ?? ""));
  const documentId = !wide && financial === "finance" && params.get("view") === "invoices" ? params.get("documentId") : null;
  const returnLabel = documentId ? t("studioFlow.docs.back", { ns: "translation" }) : fromFinance ? t("studioFlow.hub.finance", { ns: "translation" }) : t("studio");
  const returnPath = fromFinance ? studioAccountLink("finance") : "/studio/account";
  const editing = path === "/studio/scan" || path === "/studio/editor" || !!financial || path === "/studio/profile" || path === "/studio/desk";
  useEffect(() => editing ? undefined : startVisiblePolling(retryResult, interval), [retryResult, interval, editing]);
  function savedEvent(event: Event) {
    if (event.organizerId !== id) return;
    query.setData(items => [event, ...items.filter(item => item.id !== event.id)]);
    void retryResult();
  }
  function removedEvent(eventId: string) {
    query.setData(items => items.filter(item => item.id !== eventId));
    void retryResult();
  }
  const routeId = ["/studio/event", "/studio/manage", "/studio/team", "/studio/report", "/studio/desk", "/studio/scan", "/studio/editor", "/studio/finance"].includes(path) ? legacyId : null;
  const validId = events.find(event => event.id === routeId)?.id;
  useEffect(() => {
    if (!validId) return;
    remember(validId);
    try { sessionStorage.setItem(workspaceKey, validId); } catch { /* Memory only. */ }
  }, [validId, workspaceKey]);
  const home = studioHome(events, selected, now);
  const workspaceEvent = events.find(event => event.id === remembered && event.organizerId === id);
  const root = studioFlowTabs.find(key => destinations[key].href === path);
  const rail = path === "/studio/scan" ? "scans" : fromFinance && !wide ? "finance" : root ?? financial ?? (path === "/studio/profile" ? "profile" :
    path === "/studio/promotions" ? "promotions" : path === "/studio/team" ? "team" :
    path === "/studio/report" ? (params.get("view") === "scans" ? "scans" : "events") :
    path === "/studio/desk" ? "wardrobe" : "events");
  const independent = path === "/studio/scan" || !!financial || path === "/studio/profile" || path === "/studio/desk" || path === "/studio/account";
  const close = () => setSwitching(false);
  function choose(eventId: string) {
    setSelected(eventId);
    remember(eventId);
    try { sessionStorage.setItem(workspaceKey, eventId); } catch { /* Memory only. */ }
    try { sessionStorage.setItem(key, eventId); } catch { /* Memory-only selection. */ }
    close();
  }
  return <div className={s.root} data-root={rail} data-wide-studio={wide || undefined} data-profile={!root || undefined} data-studio-section={financial}>
    <Context.Provider value={{ ...home, workspaceEvent, user, events, now, choose, savedEvent, removedEvent, openSwitcher: () => setSwitching(true) }}>
      <WorkspaceRail tab={rail} remembered={remembered} requested={routeId} />
      {legacy ? <RequestProgress /> : financial ? <div className={s.workspace}>
        <section>
          {!(wide && (financial === "finance" || financial === "invoicing")) && financial !== "promotions" && !stripe &&
            (documentId ? <button className={s.return} type="button" data-testid="studio-document-back" onClick={() => {
              if (window.history.state?.studioDocument === documentId) return window.history.back();
              const url = new URL(location.href);
              url.searchParams.delete("documentId");
              window.history.replaceState(null, "", url);
            }}><ChevronLeft size={20} /><span>{returnLabel}</span></button> :
              <BackLink className={s.return} href={returnPath} canReturnTo={url => url.split("?")[0] === returnPath && !url.includes("view=")}
                aria-label={returnLabel} data-testid="studio-account-return">
                <ChevronLeft size={20} /><span>{returnLabel}</span>
              </BackLink>)}
          {scopedFinance && query.pending ? <RequestProgress /> :
            scopedFinance && query.error ? <RequestError className="m-5" busy={query.refreshing} onRetry={query.retry} /> : children}
        </section>
      </div> : independent ? children : query.pending ? <RequestProgress className="min-h-[65dvh] justify-center" /> :
        query.error || query.refreshError ? <RequestError className="m-5" busy={query.refreshing} onRetry={query.retry} /> :
          children}
      {!wide && root && <StudioDock selection={root ? undefined : "events"}/>}
      {switching && <ModalFrame open onClose={close} label={t("switch")} sheet>
        <ModalHeader title={t("switch")} onClose={close} />
        <div className={s.options}>
          {workspaceOptions(home.live, i18n.language, now).map(option => <button key={option.value} type="button" onClick={() => choose(option.value)}
            aria-pressed={option.value === home.featured?.id} data-testid={"studio-select-" + option.value}>
            <StudioEventImage src={option.image} width={54} height={54} />
            <span>{option.label}<small>{option.subtitle}</small></span>
            {option.value === home.featured?.id && <Check aria-hidden size={20} />}
          </button>)}
        </div>
      </ModalFrame>}
    </Context.Provider>
  </div>;
}

export function StudioBrand({ className }: { className: string }) {
  return <Image className={className} src="/spottr-studio-logo.svg" alt="SPOTTR Studio"
    width={1902} height={318} loading="eager" unoptimized draggable={false} />;
}

type RailPage = WorkspacePage | keyof typeof destinations | "promotions" | "finance" | "invoicing" | "purchases" | "profile";

const eventLinks = {
  summary: [LayoutDashboard, "railSummary"], tickets: [Ticket, "railTickets"], guests: [Mail, "railGuests"],
  team: [UsersRound, "railAccess"], scans: [ScanLine, "railScans"], wardrobe: [Shirt, "wardrobe"],
} as const;

function workspaceLink(id: string, page: WorkspacePage) {
  if (page === "team") return entryLink(id, "team");
  if (page === "scans") return reportLink(id, "scans");
  if (page === "wardrobe") return deskLink(id);
  return manageLink(id, "studio-events") + "&section=" + page;
}

export function MobileEventNav({ page, disabled = false, readOnly, onSection, totals, backHref, phonePage, onTab, onBack }: {
  phonePage?: PhoneTab; onTab?(value: PhoneTab):void; onBack?():void;
  backHref?: string;
  totals?: StudioOperations["scans"];
  page: WorkspacePage | "more"; disabled?: boolean; readOnly?: boolean;
  onSection?(section: EditionPage): void;
}) {
  const data = useContext(Context);
  const params = useSearchParams();
  const router = useRouter();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const wide = useStudioDesktop();
  const owned = useMemo(() => data?.events.filter(event => event.organizerId === data.user.properties.id) ?? [],
    [data?.events, data?.user.properties.id]);
  const options = useMemo(() => workspaceOptions(owned, i18n.language,data?.now), [owned, i18n.language,data?.now]);
  const eventId = params.get("eventId");
  if (wide || !data || !eventId) return null;
  const { current, pages, destination } = studioWorkspace(owned, eventId, undefined, undefined, data.now);
  if (!current) return null;
  const origin = editionOrigin(params.get("origin") ?? params.get("from"));
  const link = (id: string, key: WorkspacePage) => {
    if (key === "summary") return manageLink(id, origin);
    if (key === "tickets" || key === "guests") return manageLink(id, origin) + "&section=" + key;
    // Keep the entry point when switching between events in an operational screen.
    const from = params.get("from");
    const route = key === "team" ? entryLink(id, key, from === "event" || from === "scans" ? from : undefined)
      : key === "scans" ? reportLink(id, key, from === "event") : deskLink(id, from === "event");
    return from === "event" ? route + "&origin=" + origin : route;
  };
  if (!phonePage) return null;
  const tabs = phoneTabs(studioEdition(current, data.now), i18n.language.startsWith("ro"));
  const back = origin === "studio" ? destinations.home.href :
    origin === "studio-account" ? destinations.studio.href : destinations.events.href;
  return <div className={s.eventNav} data-mobile-workspace="" inert={disabled}>
    <div className={s.eventHeading}>
      {onBack ? <button className={s.eventBack} aria-label={t("goBack")} data-testid="studio-event-back" onClick={onBack}><ChevronLeft size={22}/></button> :
      <BackLink href={back} canReturnTo={path => path.split("?")[0] === back} className={s.eventBack} aria-label={t("goBack")} data-testid="studio-event-back"><ChevronLeft size={22}/></BackLink>}
      <StudioBrand className={s.mobileLogo} />
      <StudioChoice eventPicker placeholder={t("railEvent")} testId="studio-mobile-event"
        value={current.id} options={options} onChange={next => {
          const target = destination(next, phonePage === "entries" ? "summary" : phonePage);
          if (next === current.id || !target) return;
          // The picker already owns an entry. Replace it instead of popping the new destination.
          window.dispatchEvent(new window.Event("spottr:layer-navigation"));
          const other = owned.find(item => item.id === next);
          const entries = other && phonePage === "entries" && phoneTabs(studioEdition(other, data.now),false).some(item => item.value === "entries");
          router.replace(link(next, target) + (entries ? "&section=entries" : ""));
        }} />
    </div>
    {tabs.length > 1 && <PillTabs navigation label={current.title} count={tabs.length} index={tabs.findIndex(item => item.value === phonePage)}>
      {tabs.map(({ value, label }) => <button key={value} type="button" aria-pressed={phonePage === value} disabled={disabled}
        data-testid={"studio-shortcut-" + value} onClick={() => onTab?.(value)}>{label}</button>)}
    </PillTabs>}
  </div>;
}

function WorkspaceRail({ tab, remembered, requested }: { tab: RailPage; remembered?: string; requested: string | null }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { user, featured, events, now } = useStudio();
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const wide = useStudioDesktop();
  const owned = useMemo(() => events.filter(event => event.organizerId === user.properties.id), [events, user.properties.id]);
  const { current, destination, pages } = studioWorkspace(owned, requested, remembered, featured, now);
  const options = useMemo(() => workspaceOptions(owned, i18n.language), [owned, i18n.language]);
  const active = path === "/studio/event" ? editionPage(params.get("section")) : tab === "purchases" ? (wide ? "finance" : "studio") : tab === "profile" ? "studio" : tab;
  const item = (page: RailPage) => ({
    "aria-current": active === page ? "page" as const : undefined,
    "data-testid": "studio-nav-" + page,
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (!wide || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (e.currentTarget.href === location.href) e.preventDefault();
    },
  });
  const name = user.properties.username || t("account");
  return <nav className={s.rail} aria-label="Studio">
    <strong><StudioBrand className={s.railLogo} /></strong>
    <Link href="/studio" {...item("home")}><Home />{t("overviewTitle")}</Link>
    <Link href="/studio/events" {...item("events")}><CalendarDays />{t("events")}</Link>
    {options.length > 0 && <>
      <span className={s.group}>{t("railEvent")}</span>
      <StudioChoice eventPicker placeholder={t("choose")} testId="studio-workspace-event"
        value={current?.id ?? ""} options={options} onChange={next => {
          const page = destination(next, active);
          if (page && (next !== current?.id || page !== active)) router.push(workspaceLink(next, page));
        }} />
      {current && pages.map(page => {
        const [Icon, label] = eventLinks[page];
        return <Link key={page} {...item(page)} href={workspaceLink(current.id, page)}><Icon />{t(label)}</Link>;
      })}
    </>}
    <span className={s.group}>{t("railOrg")}</span>
    <Link {...item("promotions")} href={studioAccountLink("promotions")}><Megaphone />{t("hub.promotions")}</Link>
    <Link {...item("finance")} href={studioAccountLink("finance")}><Wallet />{t("hub.finance")}</Link>
    <Link {...item("invoicing")} href={studioAccountLink("invoicing")}><ReceiptText />{t("hub.invoicing")}</Link>
    <Link href="/studio/account" {...item("studio")}><Settings />{t("railSettings")}</Link>
    <Link className={s.identity} href="/studio/account"><span>{name.slice(0,2)}</span>
      <div>{name}<small>{t("railRole")}</small></div>
    </Link>
  </nav>;
}

export function StudioDock({ selection }: { selection?: keyof typeof destinations }) {
  const { t } = useTranslation(undefined, {keyPrefix:"studioFlow"});
  const path = usePathname();
  const active = selection ?? studioMobileTabs.find(tab => destinations[tab].href === path) ?? (path === "/studio/promotions" || path === "/studio/profile" ? "studio" : "home");
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [index, highlight] = useOptimistic(studioMobileTabs.indexOf(active));
  const items = studioMobileTabs.map(key => {
    const { href, icon: Icon } = destinations[key];
    const label = t(key === "studio" ? "account" : key === "scan" ? "scanTab" : key);
    return { label, url: href, testId: key === "scan" ? "studio-scan-tab" : "studio-" + key,
      icon: <span className={s.navItem} aria-hidden><Icon size={19} color="white"/>{label}</span> };
  });
  useEffect(() => {
    const timer = window.setTimeout(() => {
      for (const { href } of Object.values(destinations)) router.prefetch(href);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [router]);
  return <footer className={s.footer}>
    <div className={s.mobileDock}>
      <BottomNavSurface items={items} activeIndex={index} indicatorIndex={index}
        handleTabClick={(next, url) => {
          if (!pending && path === url) return scrollClientPageToTop();
          transition(() => {
            highlight(next);
            router.replace(url);
          });
        }} />
    </div>
  </footer>;
}

export function LivePicker() {
  const { live, featured, openSwitcher, choose } = useStudio();
  const { t } = useTranslation("studio");
  const desktop = useStudioDesktop();
  if (desktop && live.length > 1) return <StudioChoice eventPicker label={t("switch")} placeholder={t("switch")}
    testId="studio-live-picker" value={featured?.id ?? ""} onChange={choose}
    options={live.map(event => ({ value:event.id, label:event.title, subtitle:eventLabel(event), image:event.bannerUrl ?? undefined }))}/>;
  return live.length > 1 ?
    <button className={s.live} type="button" aria-haspopup="dialog" onClick={openSwitcher}>
      {t("liveCount", { count: live.length })}<ChevronDown size={16} aria-hidden />
    </button> :
    <span className={s.live}>{t("live")}</span>;
}

export function eventLabel(event: Event, dateFirst = false, weekdayLocale?: string) {
  const date = weekdayLocale && Number.isFinite(Date.parse(event.startTime)) ?
    new Date(event.startTime).toLocaleDateString(weekdayLocale === "ro" ? "ro-RO" : "en-GB",
      { weekday: "short", day: "numeric", month: "short" }).replace(",", "") :
    formatEventDateShort(event.startTime);
  return [...(dateFirst ? [date, event.locationName] : [event.locationName, date]),
    formatEventTime(event.startTime)].filter(Boolean).join("　·　");
}
