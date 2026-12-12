"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useStudioScroll } from "../../components/useStudioScroll";
import { ArrowLeft, Pencil, ScanLine, Shirt } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ActionButton, ActionLink } from "@/components/ui/ActionButton";
import { RequestError } from "@/components/ui/RequestFeedback";
import { useDataProvider } from "@/core/DataProviderContext";
import type { Event, User } from "@/core/DataProvider";
import { formatEventDateTime } from "@/features/events/dateFormat";
import { useDashboardClock } from "@/features/events/useDashboardClock";
import { routeForPlatform } from "@/lib/native/navigation";
import { EventManagementActions } from "../../components/EventManagementActions";
import { prepareEventTemplate } from "../eventTemplate";
import {
  dashboardEventCapabilities, dashboardEventStatus, studioEventMetrics, dashboardEventSummarySections, type DashboardEventSummarySection,
} from "@packages/app-core/events/dashboardEvents";

const sectionKeys = {
  overview: "dashboardNav.summaryOverview", lineup: "dashboardNav.summaryLineup",
  tickets: "dashboardNav.summaryTickets", admin: "dashboardNav.summaryAdmin",
};

export default function EventSummary() {
  const { eventId } = useParams<{ eventId: string }>();
  const { user } = useDataProvider();
  const [mobileId, setMobileId] = useState<string>();
  useEffect(() => {
    if (eventId === "mobile") setMobileId(new URLSearchParams(location.search).get("dashboardEventId") ?? "");
  }, [eventId]);
  const id = eventId === "mobile" ? mobileId : eventId;
  if (!user || id === undefined) return null;
  return <EventSummaryContent key={`${user.properties.id}:${id}`} user={user} id={id} />;
}

function EventSummaryContent({ user, id }: { user: User; id: string }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const [event, setEvent] = useState<Event>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [backHref, setBackHref] = useState("/dashboard/events");
  const [section, setSection] = useState<DashboardEventSummarySection>("overview");
  const events = useMemo(() => event ? [event] : [], [event]);
  const now = useDashboardClock(events);
  useEffect(() => {
    const source = new URLSearchParams(location.search);
    const list = new URLSearchParams();
    for (const key of ["filter", "q"]) {
      const value = source.get(key);
      if (value) list.set(key, value);
    }
    if (source.get("from") === "dashboard") setBackHref("/dashboard");
    else if (source.get("from") === "studio") setBackHref("/studio");
    else if (source.get("from") === "studio-events") setBackHref("/studio/events");
    else if (source.get("from") === "studio-account") setBackHref("/studio/account");
    else if (list.size) setBackHref("/dashboard/events?" + list);
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    setFailed(false);
    void user.handleGetOrganizerEvent(id).then(data => {
      if (active) setEvent(data);
    }, () => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [user, id, attempt]);

  useStudioScroll(user.properties.id, "event-" + id, !!event);
  const operationQuery = new URLSearchParams({ eventId: id, from: "event" });
  if (backHref === "/dashboard") operationQuery.set("origin", "dashboard");
  else {
    const list = new URLSearchParams(backHref.split("?")[1]);
    list.forEach((value, key) => operationQuery.set(key, value));
  }
  const back = <ActionLink tone="secondary" href={backHref} className="!w-11 !px-0" aria-label={t(backHref === "/dashboard" ? "dashboardNav.backToDashboard" : "dashboardNav.backToEvents")}>
    <ArrowLeft aria-hidden size={18} />
  </ActionLink>;
  if (!event) return <main className="mx-auto max-w-[1120px] space-y-4 px-5 py-8 sm:px-8">
    {back}
    {!id ? <p role="alert">{t("dashboardNav.missingEvent")}</p> : failed
      ? <RequestError message={t("eventForm.loadFailed")} onRetry={() => setAttempt(value => value + 1)} />
      : <div aria-busy="true" className="min-h-64 rounded-[24px] bg-[var(--ui-surface)]" />}
  </main>;

  const state = dashboardEventCapabilities(event, now);
  const counts = studioEventMetrics(event);
  const metrics = [
    ["dashboard.ticketsSold", counts.sold, counts.capacity !== undefined ? "/ " + counts.capacity : ""],
    ["organizerEvents.revenue", counts.revenue, "RON"],
    ["dashboard.ticketsScanned", counts.scanned, ""],
  ] as const;
  const editHref = routeForPlatform(`/dashboard/events/${event.id}/edit`);
  const status = dashboardEventStatus(event, now);
  const dateRange = [formatEventDateTime(event.startTime), formatEventDateTime(event.endTime)].filter(Boolean).join(" – ");
  const money = new Intl.NumberFormat(i18n.language, { style: "currency", currency: "RON" });
  return (
    <main data-testid="dashboard-event-summary" className="mx-auto flex max-w-[1120px] flex-col gap-4 px-5 pb-[max(32px,var(--native-safe-bottom))] pt-4 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        {back}
        {state.editable && <ActionLink tone="secondary" data-testid="dashboard-event-edit" href={editHref}>
          <Pencil size={16}/> {t(event.status === "draft" ? "dashboardNav.continueEditing" : "eventForm.editEvent")}
        </ActionLink>}
      </div>
      <header className="relative isolate flex min-h-[204px] sm:min-h-64 flex-col justify-end overflow-hidden rounded-[24px] bg-[var(--ui-surface)] p-5 sm:p-8">
        {event.bannerUrl && <img src={event.bannerUrl} alt="" className="absolute inset-0 -z-20 size-full object-cover" />}
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/95 via-black/65 to-black/15" />
        <span className={`mb-4 self-start rounded-full bg-black/70 px-3 py-1.5 text-xs ${state.live ? "text-primary" : ""}`}>{t(status)}</span>
        <h1 className="text-[28px] leading-tight font-bold sm:text-[40px] wrap-anywhere">{event.title}</h1>
        <p className="mt-1 text-sm leading-5 text-white/90">{dateRange}</p>
        <p className="mt-1 text-sm text-white/75">{[event.locationName, event.city].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-sm text-white/75">{[event.category, event.vibe].filter(Boolean).join(" · ")}</p>
        {event.status === "scheduled" && event.publishAt && (
          <p className="mt-2 text-sm text-white/85">{t("organizerEvents.publishesAt", { date: formatEventDateTime(event.publishAt) })}</p>
        )}
      </header>
      <div className="flex flex-wrap gap-3 empty:hidden [&>a]:flex-1 [&>a]:!px-2 sm:[&>a]:max-w-60">
        {state.canUseTemplate && <ActionButton onClick={() => {
          prepareEventTemplate(event);
          router.push("/dashboard/events/new?template=1");
        }}>{t("eventForm.useAsTemplate")}</ActionButton>}
        {state.live && !event.externalTicketUrl && <ActionLink href={`/dashboard/ticket-validation?${operationQuery}`}><ScanLine size={17}/>{t("dashboardNav.ticketValidation")}</ActionLink>}
        {(state.live || state.past) && <ActionLink tone="secondary" href={`/dashboard/wardrobe?${operationQuery}`}><Shirt size={17}/>{t("dashboardNav.wardrobe")}</ActionLink>}

        {state.editable && !state.live && event.status === "published" &&
          <ActionLink tone="secondary" href={`/dashboard/promotions?${operationQuery}`}>{t("dashboardNav.newPromotion")}</ActionLink>}
      </div>
      <dl className="flex flex-wrap gap-2 empty:hidden">
        {metrics.map(([key,value,unit]) => value === undefined ? null : <div key={key} className="min-w-[96px] flex-1 rounded-2xl border border-white/10 bg-[var(--ui-surface)] p-3 sm:p-4">
          <dt className="text-[13px] text-muted-foreground">{t(key)}</dt>
          <dd className="mt-1 text-xl font-bold tabular-nums wrap-anywhere">{value.toLocaleString(i18n.language)}
            {unit && <span className="mt-1 block text-[13px] font-normal text-muted-foreground">{unit}</span>}
          </dd>
        </div>)}
      </dl>
      <nav aria-label={t("eventForm.details")} className="flex flex-wrap gap-x-1">
        {dashboardEventSummarySections.map(item => <ActionButton key={item} tone={section === item ? "secondary" : "ghost"}
          className="!px-2 !text-[13px] aria-[pressed=false]:!text-muted-foreground" aria-pressed={section === item}
          onClick={() => setSection(item)}>{t(sectionKeys[item])}</ActionButton>)}
      </nav>
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">{t(section === "overview" || section === "tickets" ? "dashboardNav.ticketStock" : sectionKeys[section])}</h2>
        {(section === "overview" || section === "tickets") && (event.externalTicketUrl
          ? <p className="text-muted-foreground">{t("dashboardNav.externalTickets")}</p>
          : event.ticketTypes.length ? <ul className="divide-y divide-white/10 rounded-[20px] border border-white/10 bg-[var(--ui-surface)] px-4">
            {event.ticketTypes.map(ticket => <li key={ticket.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div><strong>{ticket.name}</strong>
                {ticket.ticketsSold != null && <p className="mt-1 text-[13px] text-muted-foreground">{ticket.ticketsSold} / {ticket.capacity} · {t("dashboardNav.remaining", {count: Math.max(0, ticket.capacity-ticket.ticketsSold)})}</p>}
                {section === "tickets" && <p className="mt-2 text-[13px] text-muted-foreground">{[ticket.startSales,ticket.endSales].filter(Boolean).map(date => formatEventDateTime(date)).join(" – ")}</p>}
              </div><strong className="tabular-nums">{money.format(ticket.priceRon)}</strong>
            </li>)}
          </ul> : <p className="text-muted-foreground">{t("dashboardNav.noTicketTypes")}</p>)}
        {section === "overview" && <>
          {event.description && <><h2 className="text-xl font-semibold">{t("dashboardNav.eventDetails")}</h2>
            <p className="max-w-3xl whitespace-pre-wrap leading-6">{event.description}</p></>}
          <div className="flex flex-wrap gap-3 text-sm text-muted-foreground empty:hidden">
            {counts.attendance !== undefined && <span>{t("organizerEvents.going", {count: counts.attendance})}</span>}
            {counts.interested !== undefined && <span>{t("organizerEvents.interested", {count: counts.interested})}</span>}
            {counts.estimate && <span>{t("organizerEvents.estimate", counts.estimate)}</span>}
          </div>
        </>}
        {section === "lineup" && (event.lineup.length ? <ul className="divide-y divide-white/10">
          {event.lineup.map(artist => <li className="py-3" key={artist.id}>{artist.name}</li>)}
        </ul> : <p className="text-muted-foreground">{t("dashboardNav.noLineup")}</p>)}
        {section === "admin" && <EventManagementActions event={event} readOnly={!state.editable}
          onRequested={() => setEvent({ ...event, status: "cancel_pending" })} />}
      </section>
    </main>
  );
}
