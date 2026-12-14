"use client";

import { createContext, Suspense, useContext, useEffect, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { BottomNavSurface } from "@/components/BottomNav";
import { StudioEventImage } from "./StudioEventImage";
import { scrollClientPageToTop } from "@/components/ClientNavigation";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, Check, ChevronDown, ChevronLeft, CircleUserRound, Home, Megaphone, ReceiptText, Settings, ScanLine, Shirt, UsersRound, Wallet } from "lucide-react";
import { ApiClient } from "@packages/api-client/client";
import { studioFlowTabs, studioHome } from "@packages/app-core/studio/flow";
import { overviewInterval } from "@packages/app-core/dashboard/polling";
import { type Event, type User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { useDashboardClock } from "@/features/events/useDashboardClock";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { deskLink, entryLink, reportLink } from "./edition";
import { stripeGuidePath, studioAccountLink, studioFinancialSection } from "./studioAccountLink";
import { StudioChoice } from "./StudioChoice";
import { StudioShift } from "./StudioShift";
import { useStudioDesktop } from "./useStudioDesktop";
import s from "./workspace.module.css";

const destinations = {
  home: { href: "/studio", icon: Home },
  events: { href: "/studio/events", icon: CalendarDays },
  studio: { href: "/studio/account", icon: CircleUserRound },
};

type Workspace = ReturnType<typeof studioHome<Event>> & {
  user: User;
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
  if ((path === "/studio/scan" && (!wide || !isOrganizer)) || (path === "/studio/desk" && !isOrganizer)) return <div className={s.root} style={{ paddingBottom: 0 }}>{children}</div>;
  return <Suspense fallback={<RequestProgress />}><WorkspaceRoute user={user} organizer={isOrganizer}>{children}</WorkspaceRoute></Suspense>;
}

function WorkspaceRoute({ user, organizer, children }: { user:User; organizer:boolean; children:ReactNode }) {
  const params = useSearchParams();
  const desk = usePathname() === "/studio" && params.get("station") === "desk";
  if (!organizer || desk) return <div className={s.root} style={{ paddingBottom: 0 }}>
    <StudioShift key={user.properties.id} user={user} deskOnly={desk}/>
  </div>;
  return <OrganizerWorkspace key={user.properties.id + ":" + user.properties.role} user={user}>{children}</OrganizerWorkspace>;
}

function OrganizerWorkspace({ user, children }: { user: User; children: ReactNode }) {
  const { t } = useTranslation("studio");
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
  const fromFinance = ((financial === "invoicing" || financial === "purchases") && params.get("from") === "finance")
    || (financial === "finance" && params.get("view") === "invoices");
  const returnLabel = fromFinance ? t("studioFlow.hub.finance", { ns: "translation" }) : t("studio");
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
  const home = studioHome(events, selected, now);
  const root = studioFlowTabs.find(key => destinations[key].href === path);
  const rail = path === "/studio/scan" ? "scans" : fromFinance && !wide ? "finance" : root ?? financial ?? (path === "/studio/profile" ? "profile" :
    path === "/studio/promotions" ? "promotions" : path === "/studio/team" ? "team" :
    path === "/studio/report" ? (params.get("view") === "scans" ? "scans" : "events") :
    path === "/studio/desk" ? "wardrobe" : "events");
  const independent = path === "/studio/scan" || !!financial || path === "/studio/profile" || path === "/studio/desk" || path === "/studio/account";
  const close = () => setSwitching(false);
  function choose(eventId: string) {
    setSelected(eventId);
    try { sessionStorage.setItem(key, eventId); } catch { /* Memory-only selection. */ }
    close();
  }
  return <div className={s.root} data-root={rail} data-wide-studio={wide || undefined} data-profile={!root || undefined} data-studio-section={financial}>
    <Context.Provider value={{ ...home, user, events, now, choose, savedEvent, removedEvent, openSwitcher: () => setSwitching(true) }}>
      <WorkspaceRail tab={rail} />
      {legacy ? <RequestProgress /> : financial ? <div className={s.workspace}>
        <section>
          {!(wide && (financial === "finance" || financial === "invoicing")) && financial !== "promotions" && !stripe && <Link className={s.return} href={fromFinance ? studioAccountLink("finance") : "/studio/account"} aria-label={returnLabel} data-testid="studio-account-return">
            <ChevronLeft size={20} /><span>{returnLabel}</span>
          </Link>}
          {children}
        </section>
      </div> : independent ? children : query.pending ? <RequestProgress className="min-h-[65dvh] justify-center" /> :
        query.error || query.refreshError ? <RequestError className="m-5" busy={query.refreshing} onRetry={query.retry} /> :
          children}
      {root && !wide && <StudioDock />}
      {switching && <ModalFrame open onClose={close} label={t("switch")} sheet>
        <ModalHeader title={t("switch")} onClose={close} />
        <div className={s.options}>
          {home.live.map(event => <button key={event.id} type="button" onClick={() => choose(event.id)}
            aria-pressed={event.id === home.featured?.id} data-testid={"studio-select-" + event.id}>
            <StudioEventImage src={event.bannerUrl} width={54} height={54} />
            <span>{event.title}<small>{eventLabel(event)}</small></span>
            {event.id === home.featured?.id && <Check aria-hidden size={20} />}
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

type RailPage = keyof typeof destinations | "promotions" | "finance" | "invoicing" | "purchases" | "profile" | "scans" | "team" | "wardrobe";

function WorkspaceRail({ tab }: { tab: RailPage }) {
  const { t } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { user, featured, mode, events, now } = useStudio();
  const params = useSearchParams();
  const requested = params.get("eventId");
  const selected = events.find(item => item.id === requested && Date.parse(item.endTime) > now && item.status !== "draft");
  const wide = useStudioDesktop();
  const id = wide && selected ? selected.id : mode === "live" || mode === "upcoming" ? featured?.id : undefined;
  const active = tab === "purchases" ? (wide ? "finance" : "studio") : tab === "profile" ? "studio" : tab;
  const item = (page: RailPage) => ({
    "aria-current": active === page ? "page" as const : undefined,
    "data-testid": "studio-nav-" + page,
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (!wide || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (e.currentTarget.href === location.href) e.preventDefault();
    },
  });
  const name = user.properties.username || t("account");
  const tools = id && !(wide && selected ? selected : featured)?.externalTicketUrl;
  return <nav className={s.rail} aria-label="Studio">
    <strong><StudioBrand className={s.railLogo} /></strong>
    <Link href="/studio" {...item("home")}><Home />{t("overviewTitle")}</Link>
    <Link href="/studio/events" {...item("events")}><CalendarDays />{t("events")}</Link>
    {id && <>
      <hr />
      {tools && <Link {...item("scans")} href={reportLink(id,"scans")}><ScanLine />{t("scans")}</Link>}
      <Link {...item("wardrobe")} href={deskLink(id)}><Shirt />{t("wardrobe")}</Link>
      {tools && <Link {...item("team")} href={entryLink(id,"team")}><UsersRound />{t("railTeam")}</Link>}
    </>}
    <hr />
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
  const { t } = useTranslation("studio");
  const path = usePathname();
  const active = selection ?? studioFlowTabs.find(tab => destinations[tab].href === path) ?? (path === "/studio/promotions" || path === "/studio/profile" ? "studio" : "home");
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [index, highlight] = useOptimistic(studioFlowTabs.indexOf(active));
  const items = studioFlowTabs.map(key => {
    const { href, icon: Icon } = destinations[key];
    return { label: t(key), url: href, testId: "studio-" + key, icon: <Icon size={24} color="white" aria-hidden /> };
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
