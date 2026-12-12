"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  CalendarDays, ChevronLeft, ChevronRight, Clock3, CloudDownload, Copy, History, Megaphone, Pencil,
  ScanLine, Settings2, Share2, Shirt, Ticket, UsersRound,
} from "lucide-react";
import { dashboardEventCapabilities, dashboardEventStatus, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { RequestError } from "@/components/ui/RequestFeedback";
import type { Event } from "@/core/DataProvider";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { StudioTickets } from "./StudioReport";
import { StudioArchive } from "./StudioArchive";
import { adminLink, deskLink, editLink, entryLink, numberText, reportLink } from "./edition";
import { useOperations } from "./useOperations";
import s from "./edition.module.css";

export function StudioEdition() {
  const { events } = useStudio();
  const params = useSearchParams();
  const event = events.find(item => item.id === params.get("eventId"));
  const origin = params.get("from");
  const source = origin === "studio" || origin === "studio-account" ? origin : "studio-events";
  const back = source === "studio" ? "/studio" : source === "studio-account" ? "/studio/account" : "/studio/events";
  const { t } = useTranslation("studio");
  if (!event) return <main className="space-y-4 p-6"><Link href={back}>{t("back")}</Link><p role="alert">{t("unavailable")}</p></main>;
  return <Overview event={event} key={event.id} back={back} manage={adminLink(event.id, source)} />;
}

function Overview({ event, back, manage }: { event: Event; back: string; manage: string }) {
  const { now } = useStudio();
  const { t, i18n } = useTranslation("studio");
  const { t: labels } = useTranslation();
  const [dialog, show] = useState(false);
  const { data, internal, failed, retry, prepared, pending } = useOperations(event);
  const { id } = event;
  const state = dashboardEventCapabilities(event, now);
  const past = state.past || state.cancelled;
  const upcoming = !past && !state.live && event.status === "published";
  const stats = studioEventMetrics(event);
  const sold = data?.totalTicketsSold ?? stats.sold;
  const scans = data?.scans.totalScanned ?? stats.scanned;
  const revenue = data ? data.totalRevenueBani == null ? undefined : data.totalRevenueBani / 100 : stats.revenue;
  if (state.past) return <StudioArchive event={event} back={back} manage={manage} sold={sold} scans={scans} revenue={revenue}
    stored={data?.cloakroom.storedItems} failed={failed} retry={retry} allowTemplate={state.canUseTemplate}/>;
  const held = event.ticketTypes?.reduce((total, type) => total + (type.ticketsSold ?? NaN), 0);
  const available = stats.capacity != null && Number.isSafeInteger(held) && held >= (sold ?? 0) ? Math.max(0, stats.capacity - held) : undefined;
  const n = (value: number | undefined) => numberText(value, i18n.language);
  const status = state.live ? t("live") : upcoming ? t("upcoming") : labels(dashboardEventStatus(event, now));
  const edit = <Link href={editLink(id)}><Pencil size={15} />{labels("eventForm.editEvent")}</Link>;
  const admin = <Link href={manage}><Settings2 size={16} />{t("manage")}</Link>;
  const method = <Link href={reportLink(id, "social", true)}><Share2 />{t("social")}
    <span>{data?.social.attributedTickets != null && data.social.attributedTickets + " " + t("tickets")}</span><ChevronRight />
  </Link>;
  const team = <Link href={entryLink(id, "team", "event")}><UsersRound />{t("entry")}
    <span>{data && t("assignedStaff", { count: data.scans.staff })}</span><ChevronRight />
  </Link>;
  const desk = deskLink(id, true);
  const ready = pending ? t("pending", { count: pending }) : prepared ? t("ready") : t("prepare");
  return <main className={s.page} data-testid="studio-edition" data-report="edition">
    <section className={s.hero}>
      <div className={s.poster}>
        {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
        <header>
          <Link href={back} aria-label={t("back")} data-testid="studio-edition-back"><ChevronLeft size={23} /></Link>
          {!state.live && state.editable && edit}
          {upcoming && <Link href={"/studio/promotions?from=event&eventId=" + encodeURIComponent(id) + "&origin=" + (back === "/studio" ? "studio" : back === "/studio/account" ? "studio-account" : "studio-events")}>
            <Megaphone size={15} />{t("promote")}
          </Link>}
          <span data-live={state.live}>{status}</span>
        </header>
        <h1>{event.title}</h1>
        <p>{eventLabel(event)}</p>
      </div>
      {internal && event.status !== "draft" ? <div className={s.inventory}>
        <div>
          <p>{t("sold")}<strong>{n(sold)}{stats.capacity != null && " / " + n(stats.capacity)}</strong></p>
          <p>{t(upcoming ? "available" : "checked")}<strong>{n(upcoming ? available : scans)}</strong></p>
          <p>{t("revenue")}<strong>{n(revenue)} {revenue != null && <small>RON</small>}</strong></p>
        </div>
        {!!stats.capacity && sold != null && <progress aria-label={t("sold")} value={sold} max={stats.capacity} />}
        <footer>
          {available != null && <p>{t("remaining", { count: available })}</p>}
          {state.live && data && <p><ScanLine size={20} />{data.chart.total} {t("lastQuarter")}</p>}
          {!state.live && <p><CalendarDays size={20} />{eventLabel(event, true)}</p>}
        </footer>
      </div> : <p>{t(internal ? "private" : "external")}</p>}
    </section>
    <section className={s.tools}>
      <div className={s.heading}><h2>{t(upcoming ? "prep" : past ? "resultsTitle" : "overview")}</h2>
        {state.live && state.editable ? edit : admin}
      </div>
      <div className={s.rows}>
        {upcoming ? <>
          {internal && team}
          <Link href={desk}><Shirt />{t("cloakroom")}<span>{data && t(data.cloakroom.zones ? "configured" : "configure")}</span><ChevronRight /></Link>
          {internal && <>
            <Link href={entryLink(id, "offline", "event")}><CloudDownload />{t("offline")}<span>{ready}</span><ChevronRight /></Link>
            <p><Clock3 />{t("scan")}<span>{t("opensLater")}</span></p>
          </>}
        </> : <>
          {internal && (state.live || past) && <>
            <button type="button" onClick={() => show(true)}><Ticket />{t("ticketsTitle")}<span>{n(sold)} {t("soldShort")}</span><ChevronRight /></button>
            <Link href={reportLink(id, "scans", true)}>{past ? <History /> : <ScanLine />}{t(past ? "history" : "report")}
              <span>{n(scans)} {t("admittedShort")}</span><ChevronRight /></Link>
          </>}
          {(state.live || past) && method}
          {state.live && internal && team}
          {past && <Link href={desk}><Shirt />{t("unclaimed")}<span /><ChevronRight /></Link>}
          <Link href={manage}><Settings2 />{t("manageEvent")}<span /><ChevronRight /></Link>
        </>}
      </div>
      {upcoming && internal && <p>{t("prepareHelp")}</p>}
      {failed && <RequestError onRetry={retry} />}
      <div className={s.actions}>
        {state.live && <>
          {internal && <Link href={entryLink(id, "scan", "event")}><ScanLine size={20} />{t("scan")}</Link>}
          <Link href={desk}><Shirt size={20} />{t("cloakroom")}</Link>
        </>}
        {upcoming && internal && <Link href={entryLink(id, "offline", "event")}><CloudDownload size={20} />{t("prepareDevice")}</Link>}
        {event.status === "draft" && edit}
        {state.canUseTemplate && <Link href={"/studio/editor?template=" + encodeURIComponent(id) + "&from=event"}><Copy size={20} />{t("template")}</Link>}
      </div>
    </section>
    {dialog && <StudioTickets event={event} close={() => show(false)} />}
  </main>;
}
