"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, History, Home, ScanLine, Settings2, Share2,
  ShieldCheck, SlidersHorizontal, Ticket, UserCheck, UsersRound,
} from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { StudioRoster } from "./StudioRoster";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import type { Event } from "@/core/DataProvider";
import { dashboardLink, entryLink, manageLink, numberText, reportLink } from "./edition";
import { eventLabel, useStudio } from "./StudioWorkspace";
import { useOperations, type Operations } from "./useOperations";
import { ScanChart } from "./LiveCards";
import s from "./report.module.css";

type Data = NonNullable<Operations["data"]>;

export function StudioReport() {
  const params = useSearchParams();
  const { events } = useStudio();
  const event = events.find(item => item.id === params.get("eventId"));
  const view = params.get("view");
  const { t } = useTranslation("studio");
  if (!event || event.status === "draft" || (event.externalTicketUrl && view === "scans")) {
    return <main className="space-y-4 p-6"><Link href="/studio">{t("back")}</Link><p role="alert">{t("unavailable")}</p></main>;
  }
  return <Report key={event.id + ":" + view} event={event} view={view === "method" || view === "scans" ? view : "social"}
    fromEvent={params.get("from") === "event"} />;
}

function Report({ event, view, fromEvent }: { event: Event; view: "method" | "social" | "scans"; fromEvent: boolean }) {
  const { t } = useTranslation("studio");
  const { t: copy, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { data, failed, retry } = useOperations(event);
  const [dialog, open] = useState<"history" | "tickets">();
  const router = useRouter();
  const method = view === "method";
  const admissions = view === "scans";
  const canScan = event.status === "published" && Date.parse(event.endTime) > Date.now() && !event.externalTicketUrl;
  const social = reportLink(event.id, "social", fromEvent);
  const back = method ? social : fromEvent ? manageLink(event.id, "studio-events") : "/studio";
  const exit = <Link className={s.circle} href={back} aria-label={t("back")} data-testid="studio-report-back"><ChevronLeft /></Link>;
  const history = () => open("history");
  const tickets = () => open("tickets");
  const scan = () => router.push(entryLink(event.id, "scan", "scans"));
  const labels = scannerLabels(i18n.language.startsWith("ro"));
  const close = () => open(undefined);
  return <main className={s.report} data-report={view} data-testid={"studio-" + view}>
    {method && <aside>
      <section className={s.cover}>
        {event.bannerUrl && <img src={event.bannerUrl} alt="" />}
        {exit}<h2>{event.title}</h2><p>{eventLabel(event)}</p>
      </section>
      <nav className={s.related}>
        <Link href={manageLink(event.id, "studio-events")}><Home />{t("details")}<ChevronRight /></Link>
        {!event.externalTicketUrl && <button type="button" onClick={tickets}><Ticket />{t("ticketsTitle")}<ChevronRight /></button>}
        <Link href={social}><Share2 />{t("social")}<ChevronRight /></Link>
        {canScan && <Link href={entryLink(event.id, "team")}><UsersRound />{t("entry")}<ChevronRight /></Link>}
        <Link href={dashboardLink(event.id)}><Settings2 />{t("manageEvent")}<ChevronRight /></Link>
      </nav>
    </aside>}
    <header>
      {exit}<div><h1>{copy(view)}</h1><p>{event.title}</p></div>
      {view === "social" && <Link className={s.circle} aria-label={copy("method")} href={reportLink(event.id, "method", fromEvent)}><CircleHelp size={20} /></Link>}
      {admissions && <>
        <button type="button" className={s.circle} aria-label={labels.viewHistory} onClick={history}><SlidersHorizontal size={20} /></button>
        {canScan && <button type="button" className={s.scan} onClick={scan}><ScanLine size={20} />{t("scan")}</button>}
      </>}
    </header>
    {failed ? <RequestError onRetry={retry} /> : !data ? <RequestProgress /> :
      admissions ? <ScanSummary data={data} event={event} history={history} tickets={tickets} canScan={canScan} /> :
        <Social data={data} event={event} method={method} fromEvent={fromEvent} />}
    {dialog === "history" && <ValidationHistoryDrawer eventId={event.id} title={event.title} startTime={event.startTime}
      totals={data?.scans} onClose={close} onScan={canScan ? scan : undefined} />}
    {dialog === "tickets" && <StudioTickets event={event} close={close} />}
  </main>;
}

export function StudioTickets({ event, close }: { event: Event; close: () => void }) {
  return <StudioRoster event={event} close={close} />;
}

function Social({ data, event, method, fromEvent }: { data: Data; event: Event; method: boolean; fromEvent: boolean }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: local } = useTranslation("studio");
  const { social, totalTicketsSold, totalRevenueBani: revenue } = data;
  const { attributedTickets: count, attributedRevenueBani: income } = social;
  const percent = income != null && revenue ? Math.round(100 * income / revenue) : null;
  const rows = <div className={s.rows}>
    {([["shares", "shareHelp", Share2], ["groups", "groupHelp", UsersRound], ["confirmations", "goingHelp", UserCheck]] as const).map(([field, hint, Icon]) =>
      <div key={field}><span><Icon size={20} /></span><div>{t(field)}<small>{t(hint)}</small></div>
        <strong>{numberText(social[field], i18n.language)}</strong>
      </div>)}
  </div>;
  if (method) return <section className={s.method}>
    <article className={s.explain}>
      <h2>{t("attribution")}</h2>
      <div aria-hidden><span><Share2 /></span><i /><span><UsersRound /></span><i /><span><Ticket /></span></div>
      <p>{t("attributionHelp")}</p>
    </article>
    <h2>{t("forEvent", { title: event.title })}</h2>{rows}
    <article className={s.privacy}>
      <h3><ShieldCheck size={19} />{t("aggregate")}</h3>
      <p>{t("aggregatedHelp")}</p>
    </article>
  </section>;
  return <>
    <article className={s.income}>
      <p>{t("sales")}</p><strong>{income == null ? "—" : numberText(income / 100, i18n.language)} {income != null && <small>RON</small>}</strong>
      <p>{percent != null ? t("socialPercent", { percent }) : income == null ? local("external") : t("low")}</p>
      {percent != null && <progress aria-label={t("sales")} max={100} value={percent} />}
    </article>
    <section className={s.contacts}><h2>{t("connections")}</h2>{rows}</section>
    <section className={s.sales}>
      <h2>{t("impactSales")}</h2>
      <div><p><strong>{numberText(count, i18n.language)}</strong> {count == null ? local("external") : t("socialAmount", { n: totalTicketsSold })}</p>
        {count != null && totalTicketsSold > 0 && <progress aria-label={t("impactSales")} max={totalTicketsSold} value={count} />}
      </div>
    </section>
    <Link href={reportLink(event.id, "method", fromEvent)} className={s.how} data-testid="studio-how">
      <CircleHelp size={18} />{t("method")}<ChevronRight size={17} />
    </Link>
  </>;
}

function ScanSummary({ data, event, canScan, history, tickets }: {
  data: Data; event: Event; canScan: boolean; history: () => void; tickets: () => void;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: local } = useTranslation("studio");
  const { user } = useStudio();
  const { scans, chart } = data;
  const recent = useCachedClientQuery<ReadableSchema<"ValidationScanHistoryResponse"> | null>(
    scans.totalScanned ? "studio:gate:" + user.properties.id + ":" + event.id + ":" + scans.totalScanned : null,
    () => ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
      params: { path: { id: event.id }, query: { scope: "all", limit: 5 } }, cache: "no-store",
    }), null,
  );
  return <>
    <section className={s.graph}>
      <div><strong>{scans.totalScanned} / {scans.totalTickets} {t("admitted")}</strong>
        {canScan && <Link href={entryLink(event.id, "team", "scans")}><UsersRound size={17} />{local("assignedStaff", { count: scans.staff })}</Link>}
      </div>
      <p><strong>{chart.total}</strong> {t("period")}</p>
      <ScanChart chart={chart} full />
    </section>
    <section className={s.gates}>
      <h2>{t("gateTotals")}</h2>
      <h3>{t("admitted")}<strong>{scans.totalScanned}</strong></h3>
      {scans.totalTickets > 0 && <progress aria-label={t("admitted")} max={scans.totalTickets} value={scans.totalScanned} />}
      <p>{t("gateInfo")}</p>
      <div className={s.recent}>
        <h2>{t("recent")}</h2>
        {recent.error || recent.refreshError ? <RequestError onRetry={recent.retry} /> :
          recent.pending ? <RequestProgress /> : !recent.data?.scans.length ? <p>{t("noScans")}</p> :
          recent.data.scans.map(item => <article key={item.ticketId}>
            <div>{item.ticketType}<small>{item.scannedBy?.name}</small></div>
            <CheckCircle2 size={17} /><time>{formatEventTime(item.validatedAt)}</time>
          </article>)}
      </div>
    </section>
    <section className={s.refusals}>
      <div>
        <p>{t("duplicates")}<strong>{scans.duplicates ?? "—"}</strong></p>
        <p>{t("declined")}<strong>{scans.refusals ?? "—"}</strong></p>
      </div>
      <p>{t("rejectedHint")} {scans.recordedSince ? t("scanSince", { date: formatEventDateShort(scans.recordedSince) }) : t("missingRejections")}</p>
    </section>
    <div className={s.actions}>
      <button type="button" onClick={tickets}><Ticket size={20} />{local("ticketsTitle")}</button>
      <button type="button" onClick={history}><History size={20} />{scannerLabels(i18n.language.startsWith("ro")).viewHistory}</button>
    </div>
  </>;
}
