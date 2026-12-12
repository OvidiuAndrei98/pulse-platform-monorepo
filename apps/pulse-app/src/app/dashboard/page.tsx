"use client";

import { useStudioScroll } from "./components/useStudioScroll";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ScanLine,
  Shirt,
  Megaphone,
  Plus,
  CalendarDays,
  ChevronRight,
} from "lucide-react";
import { type Event, User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import {
  formatEventDateShort,
  formatEventTime,
} from "@/features/events/dateFormat";
import { useTranslation } from "react-i18next";
import { routeForPlatform } from "@/lib/native/navigation";
import { useEventDetails } from "@/components/EventDetailsSheet";
import { useRouter } from "next/navigation";
import {
  dashboardTicketCounts,
  isDashboardEventLive,
  selectDashboardEvent,
} from "@packages/app-core/events/dashboardFeatured";
import { dashboardEventCapabilities, dashboardEventGroups, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { useDashboardClock } from "@/features/events/useDashboardClock";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { overviewInterval } from "@packages/app-core/dashboard/polling";
import { ActionButton, ActionLink } from '@/components/ui/ActionButton';
import { RequestError } from '@/components/ui/RequestFeedback';
import { ThemedSelect } from "@/features/events/form/ThemedSelect";
import { prepareEventTemplate } from "./events/eventTemplate";

export default function OrganizerDashboard() {
  const router = useRouter();
  const { user } = useDataProvider();
  const { close: closeEventDetails } = useEventDetails();
  const { t, i18n } = useTranslation();
  const { events, eventsLoading, eventsError, refreshEvents } =
    User.useOrganizerEvents(user);
  useStudioScroll(user?.properties.id, "overview", !!events.length);
  const now = useDashboardClock(events);
  const interval = overviewInterval(events, now);
  useEffect(() => {
    if (!user) return;
    return startVisiblePolling(refreshEvents, interval);
  }, [user, refreshEvents, interval]);
  useEffect(() => {
    const action = new URLSearchParams(window.location.search).get("stripe");
    if (action)
      router.replace("/dashboard/finance?stripe=" + encodeURIComponent(action));
  }, [router]);
  const { upcoming: upcomingEvents, past: recentEvents } = dashboardEventGroups(
    events,
    now,
  );
  const [selectedLiveId, setSelectedLiveId] = useState<string>();
  const liveEvents = events.filter(event => isDashboardEventLive(event, now));
  const upcomingEvent = liveEvents.find(event => event.id === selectedLiveId) ?? selectDashboardEvent(events, now);
  const live = upcomingEvent ? isDashboardEventLive(upcomingEvent, now) : false;
  const counts = dashboardTicketCounts(upcomingEvent ?? {});

  const liveCount = liveEvents.length;
  const hasCounts = counts.sold !== undefined || counts.scanned !== undefined;
  const today = new Date(now).toLocaleDateString(i18n.language, {weekday:"long", day:"numeric", month:"long"});
  const name = user?.properties.username || t("dashboardNav.organizer");
  const failed = !!eventsError && !events.length;
  const empty = !failed && !eventsLoading && !events.length;
  return (
    <main className="text-foreground pb-[max(32px,var(--native-safe-bottom))]">
      <div className="mx-auto max-w-[1200px] space-y-4 px-5 pt-4 sm:px-8 lg:px-10 lg:pt-6">
        <p className="mb-12 hidden items-center gap-2 text-[13px] text-muted-foreground lg:flex">
          {name} <ChevronRight size={14} /> Dashboard
        </p>
        <header className="flex flex-col gap-3 lg:flex-row-reverse lg:items-center lg:justify-between">
          {!empty && <div className="flex items-center gap-2">
            <img className="mr-auto lg:hidden" src="/spottr-logo.svg" alt="SPOTTR" width={32} height={32} />
            <ActionLink tone="secondary" aria-label={t("dashboardNav.newPromotion")} href="/dashboard/promotions?new=1"
              className="max-lg:size-11 max-lg:px-0">
              <Megaphone aria-hidden size={20} /><span className="hidden lg:inline">{t("dashboardNav.newPromotion")}</span>
            </ActionLink>
            <Link aria-label={t("dashboardNav.newEvent")} href="/dashboard/events/new"
              className="grid size-11 place-items-center rounded-full border border-white/10 bg-[var(--ui-profile-panel)] text-primary lg:hidden">
              <Plus size={20} />
            </Link>
          </div>}
          {empty ? <div>
            <h1 className="text-[28px] leading-[34px] font-bold tracking-tight lg:text-[32px]">Dashboard</h1>
            <p className="mt-1 text-sm text-muted-foreground">{name}</p>
          </div> : <div className="min-w-0">
            <h1 className="truncate text-xl leading-6 font-bold tracking-tight lg:text-[32px] lg:leading-[38px]">
              <span className="lg:hidden">{name}</span><span className="hidden lg:inline">Dashboard</span>
            </h1>
            <p className="mt-1 text-[13px] font-semibold text-primary uppercase lg:hidden">
              {liveCount ? t("dashboardNav.liveCount", {count: liveCount}) : today}
            </p>
            <p className="mt-1 hidden text-sm text-muted-foreground lg:block">{today}</p>
          </div>}
        </header>

        {liveCount > 1 && upcomingEvent && <div className="max-w-md">
          <ThemedSelect testId="dashboard-live-picker" label={t("dashboardNav.liveCount", {count: liveCount})}
            name="studio-live-event" placeholder={t("dashboard.liveEvent")}
            value={upcomingEvent.id} onChange={setSelectedLiveId}
            options={liveEvents.map(event => ({ value:event.id, label:[event.title, event.locationName, formatEventDateShort(event.startTime), formatEventTime(event.startTime)].filter(Boolean).join(" · ") }))} />
        </div>}
        {eventsLoading && !events.length ? (
          <div aria-busy="true" className="min-h-[282px] rounded-[24px] bg-[var(--ui-surface)] lg:min-h-[286px]" />
        ) : failed ? (
          <RequestError onRetry={() => void refreshEvents()} />
        ) : upcomingEvent ? (
          <Link
            data-testid="dashboard-featured-event"
            href={routeForPlatform(`/dashboard/events/${upcomingEvent.id}?from=dashboard`)}
            onClick={closeEventDetails}
            className="relative isolate flex min-h-[282px] items-stretch overflow-hidden rounded-[20px] bg-[var(--ui-surface)] p-5 sm:min-h-[280px] sm:p-[25px] lg:min-h-[286px] lg:px-8 lg:py-7"
          >
            {upcomingEvent.bannerUrl && <img src={upcomingEvent.bannerUrl} alt=""
              className="absolute inset-0 -z-20 size-full object-cover"
              style={{ filter: "saturate(.6) brightness(.77)" }} />}
            <div className="studio-hero absolute inset-0 -z-10" />
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 sm:max-w-[min(70%,510px)]">
              <p data-testid="dashboard-featured-status" className={`-mt-1 -ml-1 mb-auto flex items-center gap-2 self-start rounded-full bg-black/90 px-3.5 py-[7px] text-[13px] leading-[18px] lg:mt-0 lg:ml-0 lg:bg-transparent lg:p-0 lg:text-primary ${hasCounts ? "lg:mb-0" : ""}`}>
                {live && <span className="size-2 rounded-full bg-primary" />}{t(live ? "dashboard.liveEvent" : "dashboard.nextEvent")}
              </p>
              <div className={hasCounts ? undefined : "pr-14 sm:pr-0"}>
                <h2 className="wrap-break-word text-[32px] leading-[1.08] font-bold sm:text-[34px] lg:text-[40px]">
                  {upcomingEvent.title}
                </h2>
                <p className="mt-1 text-sm leading-5 text-[#c5c5cb]">
                  {[upcomingEvent.locationName, formatEventDateShort(upcomingEvent.startTime), formatEventTime(upcomingEvent.startTime)].filter(Boolean).join(" · ")}
                </p>
              </div>
              {hasCounts && (
                <div className="mr-14 flex max-w-[240px] flex-wrap gap-x-6 gap-y-3 border-t border-white/10 pt-4 sm:mr-0 lg:max-w-[330px]">
                  {(["sold", "scanned"] as const).map(key => (
                    counts[key] === undefined ? null : <div key={key} className="min-w-[62px] min-[365px]:min-w-[88px]" data-testid={`dashboard-featured-${key}`}>
                      <p className="text-[22px] leading-7 tabular-nums lg:text-[23px]">{counts[key].toLocaleString(i18n.language)}</p>
                      <p className="text-[13px] leading-[18px] text-muted-foreground">{t(key === "sold" ? "dashboard.ticketsSold" : "dashboard.ticketsScanned")}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <span className="absolute right-5 bottom-6 grid size-[42px] place-items-center rounded-full border border-white/10 bg-[#121213ed] text-white lg:right-7 lg:bottom-7 lg:size-9" aria-hidden>
              <ChevronRight size={20}/>
            </span>
          </Link>
        ) : null}
        {live && upcomingEvent && <div className="flex flex-wrap items-center gap-2 max-[364px]:flex-col max-[364px]:items-stretch lg:gap-3 [&>a]:!border-white/10 [&>a]:!bg-[var(--ui-profile-panel)]">
          {!upcomingEvent.externalTicketUrl && <ActionLink tone="secondary" href={`/dashboard/ticket-validation?eventId=${encodeURIComponent(upcomingEvent.id)}&from=dashboard`} className="min-h-12 flex-1 px-2 lg:max-w-48">
            <ScanLine size={18} /> {t("dashboardNav.ticketValidation")}
          </ActionLink>}
          <ActionLink tone="secondary" href={`/dashboard/wardrobe?eventId=${encodeURIComponent(upcomingEvent.id)}&from=dashboard`} className="min-h-12 flex-1 px-2 lg:max-w-48">
            <Shirt size={18} /> {t("dashboardNav.wardrobe")}
          </ActionLink>
          <p className="ml-auto hidden min-w-0 max-w-[40%] truncate text-sm text-muted-foreground lg:block">{upcomingEvent.title}　/　{formatEventDateShort(upcomingEvent.startTime)}</p>
        </div>}
        {empty && <>
          <section className="flex min-h-[300px] flex-col items-center justify-center gap-4 rounded-[20px] bg-[var(--ui-surface)] px-4 py-7 text-center">
            <CalendarDays size={20} aria-hidden className="text-muted-foreground"/>
            <h2 className="text-xl font-bold tracking-tight">{t("dashboardNav.firstEvent")}</h2>
            <p className="max-w-[270px] text-base leading-6 text-muted-foreground">{t("dashboardNav.firstEventHint")}</p>
          </section>
          <div><ActionLink href="/dashboard/events/new"><Plus size={18}/>{t("dashboardNav.newEvent")}</ActionLink></div>
          <div className="divide-y divide-white/5 rounded-[20px] border border-white/5 bg-[var(--ui-surface)] px-4">
            {(["company","profile"] as const).map(item =>
              <Link key={item} className="flex items-center gap-3 py-3.5 text-sm" href={`/dashboard/${item}`}>
                <div className="flex-1">
                  <p className="font-bold">{t(`dashboardNav.${item}`)}</p>
                  <p className="mt-1 text-muted-foreground">{t(`dashboardNav.${item}SetupHint`)}</p>
                </div>
                <span className="font-bold">{t("dashboardNav.openEvent")}</span>
              </Link>)}
          </div>
        </>}
        {!failed && events.length > 0 && <>
        <section className="pt-3">
          <div className="mb-1 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight">
                {t("dashboard.nextEvents")}
              </h2>

            </div>
            {upcomingEvents.length > 4 && (
              <Link
                href="/dashboard/events?filter=upcoming"
                data-testid="dashboard-see-all-upcoming"
                className="text-sm text-primary transition hover:opacity-80 lg:text-foreground"
              >
                {t("common.seeAll")}
              </Link>
            )}
          </div>
          {upcomingEvents.length ? (
            <div className="grid gap-x-8 sm:grid-cols-2">
              {upcomingEvents.slice(0, 4).map((event) => (
                <DashboardEventCard
                  key={event.id}
                  event={event}
                  onOpen={closeEventDetails}
                />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-white/15 p-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">
                {t("dashboard.noUpcomingEvents")}
              </p>
              <Link
                href="/dashboard/events/new"
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-primary/35 px-3 text-xs font-semibold text-primary transition hover:bg-primary/10"
              >
                <Plus className="h-3.5 w-3.5" />
                {t("dashboard.addEvent")}
              </Link>
            </div>
          )}
        </section>

        <section className="pt-3">
          <div className="mb-6 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight">
                {t("dashboard.recentEvents")}
              </h2>

            </div>
            {recentEvents.length > 2 && (
              <Link
                href="/dashboard/events?filter=completed"
                data-testid="dashboard-see-all-completed"
                className="text-sm text-primary transition hover:opacity-80 lg:text-foreground"
              >
                {t("common.seeAll")}
              </Link>
            )}
          </div>
          {recentEvents.length ? (
            <div className="grid gap-3">
              {recentEvents.slice(0, 2).map((event) => (
                <ArchiveEvent
                  key={event.id}
                  event={event}
                  now={now}
                  onOpen={closeEventDetails}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-white/15 p-5 text-sm text-muted-foreground">
              {t("dashboard.noRecentEvents")}
            </div>
          )}
        </section>
        </>}
      </div>
    </main>
  );
}

function DashboardEventCard({
  event,
  onOpen,
}: {
  event: Event;
  onOpen: () => void;
}) {
  return (
    <Link
      href={routeForPlatform(`/dashboard/events/${event.id}?from=dashboard`)}
      onClick={onOpen}
      className="group flex min-w-0 items-center gap-4 border-b border-white/5 py-5 transition-colors hover:bg-white/[0.08]"
    >
      <div className="size-[60px] shrink-0 overflow-hidden rounded-[14px] bg-white/5">
        {event.bannerUrl && (
          <img
            src={event.bannerUrl}
            alt=""
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold group-hover:text-primary">
          {event.title}
        </p>
        <p className="mt-1 truncate text-[13px] leading-[18px] text-muted-foreground">
          {formatEventDateShort(event.startTime)} ·{" "}
          {formatEventTime(event.startTime)}
        </p>
        <p className="mt-1 truncate text-[13px] leading-[18px] text-muted-foreground opacity-80">
          {event.locationName}
        </p>
      </div>
      <ChevronRight size={18} className="text-muted-foreground" />
    </Link>
  );
}

function ArchiveEvent({ event, now, onOpen }: { event: Event; now: number; onOpen(): void }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const { sold, capacity } = studioEventMetrics(event);
  const { canUseTemplate } = dashboardEventCapabilities(event, now);
  const start = Date.parse(event.startTime);
  const date = (options: Intl.DateTimeFormatOptions) => Number.isFinite(start)
    ? new Intl.DateTimeFormat(i18n.language === "ro" ? "ro-RO" : "en-GB", options).format(start)
    : "—";
  return (
    <article className="relative flex min-w-0 flex-col gap-3 rounded-[20px] border border-white/5 bg-[var(--ui-surface)] p-4 min-[740px]:flex-row min-[740px]:items-center min-[740px]:gap-6 min-[740px]:p-5">
      <Link href={routeForPlatform(`/dashboard/events/${event.id}?from=dashboard`)}
        onClick={onOpen} className="group flex min-w-0 items-center gap-3 after:absolute after:inset-0 min-[740px]:flex-1 min-[740px]:gap-4">
        <span className="relative isolate flex size-[72px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl bg-[var(--ui-profile-panel)] font-bold text-white">
          {event.bannerUrl && <img src={event.bannerUrl} alt="" className="absolute inset-0 -z-20 size-full object-cover" />}
          <span className="absolute inset-0 -z-10 bg-gradient-to-b from-black/15 to-black/85"/>
          <span className="text-xl leading-[26px] tracking-tight">{date({day:"numeric"})}</span>
          <span className="text-[13px] leading-[18px] uppercase">{date({month:"short"}).replace(/\.$/,"")}</span>
        </span>
        <div className="min-w-0 space-y-1 text-[13px] leading-[18px] text-muted-foreground">
          <h3 className="line-clamp-2 text-sm font-bold wrap-anywhere text-foreground group-hover:text-primary">{event.title}</h3>
          <p>{date({year:"numeric"})} · {formatEventTime(event.startTime)}</p>
          {event.locationName && <p className="truncate opacity-80">{event.locationName}</p>}
        </div>
      </Link>
      {(sold !== undefined || canUseTemplate) && (
        <div className="flex flex-wrap items-center gap-3 min-[740px]:gap-x-10">
          {sold !== undefined && <div>
            <p className="text-sm font-bold tabular-nums">{sold.toLocaleString(i18n.language)}{capacity !== undefined ? " / " + capacity.toLocaleString(i18n.language) : ""}</p>
            <p className="text-[13px] leading-[18px] text-muted-foreground">{t("dashboard.ticketsSold")}</p>
          </div>}
          {canUseTemplate && <ActionButton tone="secondary" className="relative ml-auto !border-white/10 !bg-[var(--ui-profile-panel)] min-[740px]:!px-6"
            onClick={() => {
              prepareEventTemplate(event);
              router.push("/dashboard/events/new?template=1");
            }}>{t("eventForm.useAsTemplate")}</ActionButton>}
        </div>
      )}
    </article>
  );
}
