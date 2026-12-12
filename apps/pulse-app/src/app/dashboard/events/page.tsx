"use client";

import { useStudioScroll } from "../components/useStudioScroll";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Suspense, useState } from "react";
import { ActionButton } from "@/components/ui/ActionButton";
import { RequestError } from "@/components/ui/RequestFeedback";
import { User } from "@/core/DataProvider";
import { useDataProvider } from "@/core/DataProviderContext";
import {
  formatEventDateShort,
  formatEventTime,
} from "@/features/events/dateFormat";
import { useTranslation } from "react-i18next";
import { routeForPlatform } from "@/lib/native/navigation";
import { useEventDetails } from "@/components/EventDetailsSheet";

import { useRouter, useSearchParams } from "next/navigation";
import {
  dashboardEventFilters, dashboardEventStatus, studioEventMetrics, isPastDashboardEvent,
  filterDashboardEvents,
  parseDashboardEventFilter,
  type DashboardEventFilter,
} from "@packages/app-core/events/dashboardEvents";
import { useDashboardClock } from "@/features/events/useDashboardClock";
import {Input as UIInput} from '@/components/ui/Field';
import {ActionLink as UIActionLink} from '@/components/ui/ActionButton';

function EventRowSkeleton() {
  return (
    <div className="event-card flex items-center gap-4 border border-white/10 bg-white/[0.03] p-4 sm:p-5">
      <div className="h-16 w-16 shrink-0 animate-pulse bg-white/[0.07]" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="h-3 w-20 animate-pulse bg-white/[0.08]" />
        <div className="h-4 w-2/5 animate-pulse bg-white/[0.1]" />
        <div className="h-3 w-1/3 animate-pulse bg-white/[0.06]" />
      </div>
    </div>
  );
}

export default function EventsListPage() {
  return (
    <Suspense fallback={<EventRowSkeleton />}>
      <EventsListContent />
    </Suspense>
  );
}
function EventsListContent() {
  const { t } = useTranslation();
  const { user } = useDataProvider();
  const { close: closeEventDetails } = useEventDetails();
  const { events, eventsLoading, eventsError, refreshEvents } = User.useOrganizerEvents(user);
  const router = useRouter(),
    params = useSearchParams();
  const filter = parseDashboardEventFilter(params.get("filter"));

  const setFilter = (value: DashboardEventFilter) => {
    const next = new URLSearchParams(params.toString());
    if (value === "all") next.delete("filter");
    else next.set("filter", value);
    router.replace(
      "/dashboard/events" + (next.size ? "?" + next.toString() : ""),
      { scroll: false },
    );
  };
  const now = useDashboardClock(events);
  const [q, setQ] = useState(() => params.get("q") ?? "");
  const failed = !!eventsError && !events.length;
  const loading = eventsLoading && !events.length;
  const returnQuery = new URLSearchParams();
  if (filter !== "all") returnQuery.set("filter", filter);
  if (q) returnQuery.set("q", q);

  useStudioScroll(user?.properties.id, "events", !!events.length);
  const filtered = filterDashboardEvents(events, filter, q, now);
  const filterOptions = dashboardEventFilters.map((id) => ({
    id,
    label: t("organizerEvents." + id),
  }));

  return (
    <div className="w-full text-foreground pb-[max(32px,var(--native-safe-bottom))]">
      <div className="mx-auto max-w-[1120px] space-y-5 px-5 pt-4 lg:pt-8 sm:space-y-6 sm:px-8">
        {/* HEADER SECTION */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("organizerEvents.title")}
            </h1>
            {!loading && !failed && <p className="text-xs sm:text-sm text-muted-foreground">
              {t("organizerEvents.total", {
                total: (events || []).length,
                published: (events || []).filter(
                  (e) => e.status === "published",
                ).length,
              })}
            </p>}
          </div>

          <UIActionLink
            href="/dashboard/events/new"
            className="inline-flex h-11 items-center justify-center gap-2  bg-[var(--ui-action)] px-5 text-xs font-bold  transition hover:opacity-90  shrink-0 w-full sm:w-auto lg:!hidden"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} />
            <span>{t("organizerEvents.newEvent")}</span>
          </UIActionLink>
        </div>
        <div className="space-y-3">
          <label className="block text-sm font-semibold" htmlFor="studio-search">{t("dashboardNav.searchEvent")}</label>
          <UIInput id="studio-search" value={q} onChange={event => setQ(event.target.value)}
            placeholder={t("organizerEvents.searchPlaceholder")} className="min-h-12 w-full" />
          <div className="flex flex-wrap gap-x-1">
            {filterOptions.map(option => <ActionButton key={option.id} data-testid={"dashboard-filter-" + option.id}
              tone={filter === option.id ? "secondary" : "ghost"} aria-pressed={filter === option.id}
              className="!px-3 aria-[pressed=false]:!text-muted-foreground" onClick={() => setFilter(option.id)}>
              {option.label}
            </ActionButton>)}
          </div>
        </div>

        {/* EVENTS LIST */}
        <div className="space-y-4">
          {loading && (
            <div className="space-y-4">
              <EventRowSkeleton />
              <EventRowSkeleton />
              <EventRowSkeleton />
            </div>
          )}

          {failed && <RequestError message={t("organizerEvents.loadFailed")} onRetry={() => void refreshEvents()} />}

          {!loading && !failed && filtered.length === 0 && (
            <div className="rounded-3xl border border-white/10 bg-white/5 p-8 text-center">
              <p className="text-xs sm:text-sm text-muted-foreground">
                {t(events.length ? "organizerEvents.noMatch" : "dashboard.noEvents")}
              </p>
              {!!events.length && <ActionButton tone="ghost" className="mt-3" onClick={() => { setQ(""); setFilter("all"); }}>{t("common.reset")}</ActionButton>}
            </div>
          )}

          {!failed && !loading && [false, true].map(past => {
            const rows = filtered.filter(event => isPastDashboardEvent(event, now) === past);
            if (!rows.length) return null;
            return <section key={String(past)} className="space-y-4">
              <h2 className="text-xl font-semibold">{t(past ? "dashboardNav.pastEvents" : "dashboardNav.currentEvents")}</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6">
                {rows.map(event => {
                  const { sold, capacity } = studioEventMetrics(event);
                  const status = dashboardEventStatus(event, now);
                  return <Link data-studio-drilldown key={event.id} data-testid={`dashboard-event-${event.id}`}
                    href={routeForPlatform(`/dashboard/events/${event.id}${returnQuery.size ? "?" + returnQuery : ""}`)}
                    onClick={closeEventDetails} className="group flex min-w-0 flex-col overflow-hidden rounded-[20px] bg-[var(--ui-surface)] ring-1 ring-inset ring-white/5 hover:ring-white/20">
                    <div className="relative aspect-[2.05] bg-white/5">
                      {event.bannerUrl && <img alt="" src={event.bannerUrl} className="absolute inset-0 size-full object-cover" />}
                      <span className={`absolute top-3 left-3 rounded-full bg-black px-2.5 py-1.5 text-[13px] font-semibold ${status === "dashboard.liveEvent" ? "text-primary" : ""}`}>{t(status)}</span>
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-4 text-[13px] text-muted-foreground">
                      <h3 className="text-lg font-bold text-foreground wrap-anywhere">{event.title}</h3>
                      <p>{formatEventDateShort(event.startTime)} · {formatEventTime(event.startTime)}</p>
                      <p>{event.locationName}</p>
                      {event.status === "scheduled" && event.publishAt && <p>{t("organizerEvents.publishesAt", {date: formatEventDateShort(event.publishAt)+" · "+formatEventTime(event.publishAt)})}</p>}
                      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                        <div>
                          {sold !== undefined && <p className="text-sm font-semibold text-foreground tabular-nums">{sold}{capacity !== undefined ? " / " + capacity : ""}</p>}
                          {event.externalTicketUrl ? t("dashboardNav.externalTickets") : sold === undefined ? "—" : t("dashboard.ticketsSold")}
                        </div>
                        <span className="rounded-full border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-foreground group-hover:bg-white/10">{t("dashboardNav.openEvent")}</span>
                      </div>
                    </div>
                  </Link>;
                })}
              </div>
            </section>;
          })}
        </div>
      </div>
    </div>
  );
}
