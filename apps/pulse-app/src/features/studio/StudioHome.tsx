"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  CalendarDays, ChevronRight, CloudDownload, ImagePlus, MapPin, MoreHorizontal,
  Pencil, Plus, ScanLine, Settings2, Shirt, Ticket, UsersRound,
} from "lucide-react";
import { studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import { useStudioScroll } from "@/app/dashboard/components/useStudioScroll";
import { RequestError } from "@/components/ui/RequestFeedback";
import type { Event } from "@/core/DataProvider";
import { StudioTickets } from "./StudioReport";
import { deskLink, editLink, entryLink, manageLink, numberText, reportLink } from "./edition";
import { Brand, eventLabel, LivePicker, useStudio } from "./StudioWorkspace";
import { useOperations, type Operations } from "./useOperations";
import { LiveCards } from "./LiveCards";
import s from "./home.module.css";

type Panel = "tickets" | "scans" | "social";

export function StudioHome() {
  const { featured, user } = useStudio();
  useStudioScroll(user.properties.id, "studio-home", true);
  return <Edition key={featured?.id} />;
}

function Edition() {
  const { mode, featured: event } = useStudio();
  const router = useRouter();
  const { t } = useTranslation("studio");
  const [tickets, openTickets] = useState(false);
  const operations = useOperations();
  const show = (panel: Panel) => {
    if (!event) return;
    if (panel === "tickets") openTickets(true);
    else router.push(reportLink(event.id, panel));
  };
  return <main className={s.page} data-mode={mode} data-testid={"studio-" + mode}>
    <div className={s.hero}>
      <Cover />
      {mode === "live" && event ?
        <LiveActions event={event} operations={operations} show={show} /> :
        mode === "upcoming" && event ?
          <Preparation event={event} operations={operations} /> :
          <GettingStarted draft={event} />}
    </div>
    {operations.failed && <RequestError className={s.error} message={t("partial")}
      busy={operations.refreshing} onRetry={operations.retry} />}
    {mode === "live" && event && <LiveCards event={event} operations={operations} show={show} />}
    {event && tickets && <StudioTickets event={event} close={() => openTickets(false)} />}
  </main>;
}

function Cover() {
  const { featured: event, mode, now } = useStudio();
  const { t, i18n } = useTranslation("studio");
  const live = mode === "live";
  const image = event ? event.bannerUrl : "/party-event.webp";
  const date = event && new Date(event.startTime);
  const day = (value: Date) => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const days = date && Number.isFinite(date.getTime()) ? (day(date) - day(new Date(now))) / 86400000 : null;
  const relative = days === null ? "" : new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto" }).format(days, "day");
  return <section className={s.cover}>
    {image && <img className={s.photo} src={image} alt="" fetchPriority="high" />}
    <div className={s.head}>
      <div className={s.brand}><Brand /></div>
      {live ? <>
        <div className={s.picker}><LivePicker /></div>
        <span className={s.liveLabel}>{t("live")}</span>
      </> : event && <span className={s.tag}>
        {mode === "draft" ? <><Pencil size={16} aria-hidden />{t("draft")}</> :
          <><CalendarDays size={16} aria-hidden />{relative.charAt(0).toLocaleUpperCase(i18n.language) + relative.slice(1)}</>}
      </span>}
    </div>
    <div className={s.title}>
      <h1 data-long={(event?.title.length ?? 0) > 24}>{event ? event.title || t("draft") :
        <><span className={s.mobile}>{t("first")}</span><span className={s.wide}>SPOTTR Studio</span></>}</h1>
      {event && live && <Link className={s.more} aria-label={t("manageEvent")} href={manageLink(event.id)}>
        <MoreHorizontal aria-hidden size={21} />
      </Link>}
    </div>
    <p>{event ? (live ? eventLabel(event) : <>
      <span className={s.mobile}>{eventLabel(event, false, i18n.language)}</span>
      <span className={s.wide}>{eventLabel(event, true)}</span>
    </>) : <><span className={s.mobile}>{t("firstHint")}</span><span className={s.wide}>{t("organizer")}</span></>}</p>
  </section>;
}

function Meter({ value, max }: { value?: number; max?: number }) {
  if (!max || value === undefined) return null;
  return <span aria-hidden className={s.meter}><span style={{ width: Math.min(100, 100 * value / max) + "%" }} /></span>;
}

function LiveActions({ event, operations: { internal, data }, show }: {
  event: Event; operations: Operations; show: (panel: Panel) => void;
}) {
  const { t, i18n } = useTranslation("studio");
  const metrics = studioEventMetrics(event);
  const revenue = data ? (data.totalRevenueBani == null ? undefined : data.totalRevenueBani / 100) : metrics.revenue;
  const values = {
    tickets: { title: t("sold"), count: data?.totalTicketsSold ?? metrics.sold, max: metrics.capacity },
    scans: { title: t("checked"), count: data?.scans.totalScanned ?? metrics.scanned, max: data?.scans.totalTickets ?? metrics.sold },
  };
  return <section className={s.today}>
    <Link href={manageLink(event.id)} className={s.manage}><Settings2 aria-hidden size={20} />{t("manage")}</Link>
    {internal ? <div className={s.stats} data-large={numberText(revenue, i18n.language).length > 8}>
      {(["tickets", "scans"] as const).map(key => {
        const { title, count, max } = values[key];
        return <button key={key} type="button" className={s.stat} onClick={() => show(key)}>
          <span>{title}</span>
          <strong>{numberText(count, i18n.language)}
            {max != null && <span className={s.wide}> / {numberText(max, i18n.language)}</span>}
          </strong>
          <Meter value={count} max={max} />
        </button>;
      })}
      <button type="button" className={s.revenue} onClick={() => show("social")}>
        <span className={s.mobile}>{t("revenue")}</span><span className={s.wide}>{t("ticketRevenue")}</span>
        <strong>{numberText(revenue, i18n.language)} {revenue != null && <small>RON</small>}</strong>
      </button>
    </div> : <p>{t("external")}</p>}
    <div className={s.actions}>
      {internal && <Link href={entryLink(event.id, "scan")} className={s.primary} data-testid="studio-scan">
        <ScanLine aria-hidden size={20} />{t("scan")}</Link>}
      <Link href={deskLink(event.id)} className={s.white} data-testid="studio-desk">
        <Shirt aria-hidden size={20} />{t("cloakroom")}</Link>
    </div>
  </section>;
}

function Preparation({ event, operations }: { event: Event; operations: Operations }) {
  const { t, i18n } = useTranslation("studio");
  const { data, internal, prepared, pending } = operations;
  const metrics = studioEventMetrics(event);
  const sold = data?.totalTicketsSold ?? metrics.sold;
  const revenue = data ? (data.totalRevenueBani == null ? undefined : data.totalRevenueBani / 100) : metrics.revenue;
  const status = (done: boolean | undefined, label: string) => <span data-ready={done}>
    {done === undefined ? "—" : done ? label : t("notReady")}
  </span>;
  return <section className={s.prep}>
    <h2 className={s.wide}>{t("next")}</h2>
    {internal ? <div className={s.numbers}>
      <p>{t("sold")}<strong>{numberText(sold, i18n.language)} / {numberText(metrics.capacity, i18n.language)}</strong></p>
      <p>{t("revenue")}<strong>{numberText(revenue, i18n.language)} {revenue != null && "RON"}</strong></p>
      <Meter value={sold} max={metrics.capacity} />
    </div> : <p>{t("external")}</p>}
    <h3>{t("prep")}</h3>
    <div className={s.tasks}>
      {internal && <Link href={entryLink(event.id, "team")}><UsersRound size={21} aria-hidden />{t("entry")}
        {status(data && data.scans.staff > 0, t("assigned"))}</Link>}
      <Link href={deskLink(event.id)}><Shirt aria-hidden size={21} />{t("cloakroom")}
        {status(data && data.cloakroom.zones > 0, t("configured"))}</Link>
      {internal && <Link href={entryLink(event.id, "offline")}><CloudDownload size={21} aria-hidden />{t("offline")}
        {pending ? <span data-ready={false}>{t("pending", { count: pending })}</span> : status(prepared, t("ready"))}</Link>}
    </div>
    {internal && <p className={s.note}>{t("scanningOpens")}</p>}
    <Link className={s.primary} href={manageLink(event.id)}><Settings2 size={20} aria-hidden />{t("manageEvent")}</Link>
  </section>;
}

function GettingStarted({ draft }: { draft?: Event }) {
  const { t } = useTranslation("studio");
  const { past, events } = useStudio();
  const href = draft ? editLink(draft.id, "studio") : "/studio/editor";
  const archived = !draft && events.length > 0;
  return <section className={s.start}>
    <div>
      <h2 className={s.mobile}>{t(draft ? "finish" : archived ? "create" : "basics")}</h2>
      <h2 className={s.wide}>{t(draft ? "continueDraft" : archived ? "create" : "firstTitle")}</h2>
      <p className={s.mobile}>{t(draft ? "private" : "basicsHint")}</p>
      <p className={s.wide}>{t(draft ? "private" : "firstDescription")}</p>
    </div>
    <div className={s.steps}>
      {!draft && <p><ImagePlus size={21} aria-hidden />{t("details")}</p>}
      {draft ? <>
        <Link href={href}><CalendarDays size={21} aria-hidden />{t("dateVenue")}
          <span>{t(draft.locationName && Date.parse(draft.endTime) > Date.parse(draft.startTime) ? "saved" : "review")}</span>
          <ChevronRight size={16} aria-hidden /></Link>
        <Link href={href}><Ticket size={21} aria-hidden />{t("ticketsAccess")}
          <span>{t("review")}</span><ChevronRight size={16} aria-hidden /></Link>
      </> : <>
        <p><MapPin size={21} aria-hidden />{t("dateVenue")}</p>
        <p><Ticket size={21} aria-hidden />{t("ticketsAccess")}</p>
      </>}
    </div>
    {!!past.length && <Link className={s.archive} href="/studio/events?filter=completed">{t("past")} <ChevronRight size={16} aria-hidden /></Link>}
    <Link href={href} className={s.primary}>{draft ? <Pencil size={20} aria-hidden /> : <Plus size={20} aria-hidden />}
      {t(draft ? "edit" : "create")}</Link>
  </section>;
}
