"use client";

import { createContext, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, Check, ChevronDown, CircleUserRound, Home } from "lucide-react";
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
import { StudioShift } from "./StudioShift";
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
  savedEvent: (event: Event) => void;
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
  if (!user) return null;
  if (path === "/studio/scan" || path === "/studio/desk") return <div className={s.root} style={{ paddingBottom: 0 }}>{children}</div>;
  if (!isOrganizer) return <div className={s.root} style={{ paddingBottom: 0 }}>
    <Suspense fallback={<RequestProgress />}><StudioShift key={user.properties.id} user={user} /></Suspense>
  </div>;
  return <OrganizerWorkspace key={user.properties.id + ":" + user.properties.role} user={user}>{children}</OrganizerWorkspace>;
}

function OrganizerWorkspace({ user, children }: { user: User; children: ReactNode }) {
  const { t } = useTranslation("studio");
  const path = usePathname();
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
  const editing = path === "/studio/editor";
  useEffect(() => editing ? undefined : startVisiblePolling(retryResult, interval), [retryResult, interval, editing]);
  function savedEvent(event: Event) {
    if (event.organizerId !== id) return;
    query.setData(items => [event, ...items.filter(item => item.id !== event.id)]);
    void retryResult();
  }
  const home = studioHome(events, selected, now);
  const close = () => setSwitching(false);
  function choose(eventId: string) {
    setSelected(eventId);
    try { sessionStorage.setItem(key, eventId); } catch { /* Memory-only selection. */ }
    close();
  }
  return <div className={s.root} data-profile={path === "/studio/profile" || undefined} style={["/studio/event", "/studio/team", "/studio/manage", "/studio/editor"].includes(path) ? { paddingBottom: 0 } : undefined}>
    <Context.Provider value={{ ...home, user, events, now, savedEvent, openSwitcher: () => setSwitching(true) }}>
      {query.pending ? <RequestProgress className="min-h-[65dvh] justify-center" /> :
        query.error || query.refreshError ? <RequestError className="m-5" busy={query.refreshing} onRetry={query.retry} /> :
          children}
      {!editing && path !== "/studio/event" && path !== "/studio/manage" && <StudioDock picker={path === "/studio" && !query.refreshError && home.live.length > 1} />}
      {switching && <ModalFrame open onClose={close} label={t("switch")} sheet>
        <ModalHeader title={t("switch")} onClose={close} />
        <div className={s.options}>
          {home.live.map(event => <button key={event.id} type="button" onClick={() => choose(event.id)}
            aria-pressed={event.id === home.featured?.id} data-testid={"studio-select-" + event.id}>
            {event.bannerUrl && <img src={event.bannerUrl} alt="" width={54} height={54} />}
            <span>{event.title}<small>{eventLabel(event)}</small></span>
            {event.id === home.featured?.id && <Check aria-hidden size={20} />}
          </button>)}
        </div>
      </ModalFrame>}
    </Context.Provider>
  </div>;
}

export function StudioDock({ picker = false, selection }: { picker?: boolean; selection?: keyof typeof destinations }) {
  const { t } = useTranslation("studio");
  const { user } = useDataProvider();
  const path = usePathname();
  const active = selection ?? studioFlowTabs.find(tab => destinations[tab].href === path) ?? (path === "/studio/promotions" || path === "/studio/profile" ? "studio" : "home");
  const name = user?.properties.username || t("organizer");
  return <footer className={s.footer}>
    <div className={s.brand}><Brand /></div>
    <nav className={s.tabs} aria-label="SPOTTR Studio">
      {studioFlowTabs.map(tab => {
        const { href, icon: Icon } = destinations[tab];
        return <Link key={tab} href={href} data-studio-drilldown="" prefetch={false}
          data-testid={"studio-" + tab} aria-current={active === tab ? "page" : undefined}>
          <Icon aria-hidden size={22} />{t(tab)}
        </Link>;
      })}
    </nav>
    <div className={s.account}>
      {picker && <LivePicker />}
      <Link href="/studio/profile" aria-label={name}>{name.slice(0, 2)}</Link>
    </div>
  </footer>;
}

export function Brand() {
  return <img src="/spottr-studio-logo.svg" alt="SPOTTR Studio" width={144} height={24} />;
}

export function LivePicker() {
  const { live, openSwitcher } = useStudio();
  const { t } = useTranslation("studio");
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
