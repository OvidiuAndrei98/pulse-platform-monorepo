"use client";

import { studioEdition } from "@packages/app-core/studio/flow";
import { PhoneAccountGroup as Group, PhoneAccountRow as Row } from "./AccountSections";
import { phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { timeLabel, summaryModel } from "@packages/app-core/studio/summary";
import { Counters, Trail, RecentEntries } from "./EventBrief";
import b from "./brief.module.css";
import { useState } from "react";
import Link from "next/link";
import { BackLink } from "@/components/BackLink";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import {
  Link2, CloudDownload, CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, History, Home, ScanLine, Settings2, Share2,
  ShieldCheck, Ticket, UserCheck, UsersRound,
} from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { scannerLabels } from "@packages/app-core/tickets/scanner";
import type { StudioFilterValues } from "@packages/app-core/studio/filters";
import { scanGateName, scanReportGroups, scanReportPeriod, scanReportQuery, scanReportScope, type ScanReportQuery } from "@packages/app-core/studio/scanReport";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { StudioRoster } from "./StudioRoster";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import type { Event } from "@/core/DataProvider";
import { adminLink, editionParent, entryLink, manageLink, numberText, reportLink } from "./edition";
import { MobileEventNav, eventLabel, useStudio } from "./StudioWorkspace";
import { useOperations, type Operations } from "./useOperations";
import { ScanChart } from "./LiveCards";
import { useStudioDesktop } from "./useStudioDesktop";
import { AdmissionLookup, DesktopScans } from "./DesktopScans";
import { OperationsFilters } from "./OperationsFilters";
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
  return <Report key={event.id + ":" + view} event={event} view={view === "method" || view === "scans" ? view : "social"} />;
}

function Report({ event, view }: { event: Event; view: "method" | "social" | "scans" }) {
  const { t } = useTranslation("studio");
  const { t: copy } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const desktop = useStudioDesktop();
  const [statistics, showStatistics] = useState(false);
  const { i18n } = useTranslation();
  const [values, apply] = useState<StudioFilterValues>({});
  const query = scanReportQuery(values);
  const params = useSearchParams();
  const preparing = !desktop && view==="scans" && studioEdition(event, Date.now()).canPrepare;
  const setup = preparing && params.get("stats") !== "1";
  const { data, failed, retry } = useOperations(event, !desktop && view === "scans" && !setup ? query : undefined);
  const [dialog, open] = useState<"history" | "tickets">();
  const router = useRouter();
  const method = view === "method";
  const admissions = view === "scans";
  const canScan = event.status === "published" && Date.parse(event.endTime) > Date.now() && !event.externalTicketUrl;
  const parent = editionParent(event.id, params);
  const source = new URLSearchParams();
  const from = params.get("from");
  const origin = params.get("origin");
  if (parent && from) source.set("from", from);
  if (parent && origin) source.set("origin", origin);
  const returning=!desktop && params.get("returnTab")==="details";
  if(returning) source.set("returnTab","details");
  const suffix = source.size ? "&" + source : "";
  const social = reportLink(event.id, "social") + suffix;
  const how = reportLink(event.id, "method") + suffix;
  const back = preparing && !setup ? reportLink(event.id,"scans",true) : method ? social : parent && returning ? parent+"&section=details" : parent ?? "/studio";
  const exit = <BackLink canReturnTo={path => path === back} className={s.circle} href={back} aria-label={t("back")} data-testid="studio-report-back"><ChevronLeft /></BackLink>;
  const history = () => open("history");
  const tickets = () => desktop ? open("tickets") : router.push(manageLink(event.id)+"&section=find&via=scans");
  const scan = () => router.push(entryLink(event.id, "scan", "scans"));
  const close = () => open(undefined);
  if (setup) {
    const words = summaryModel(event, Date.now(), i18n.language, data).copy;
    const phone = phoneCopy(words.ro);
    const team = entryLink(event.id,"team","scans");
    return <main className={s.report} data-testid="studio-prepare">
      <header>{exit}<div><h1>{words.prepare}</h1><p>{event.title}</p></div></header>
      {failed && <RequestError onRetry={retry}/>}
      <Group>
        <Row testId="prepare-team" icon={UsersRound} title={phone.team} href={team}/>
        <Row testId="prepare-links" icon={Link2} title={phone.links} detail={words.scanOnly} href={team+"&tab=links"}/>
        {canScan && <Row testId="prepare-offline" icon={CloudDownload} title={phone.offline} href={entryLink(event.id,"offline","scans")}/>}
      </Group>
      <Group>
        <Row testId="prepare-ticket" icon={Ticket} title={words.search} onClick={tickets}/>
        <Row testId="prepare-history" icon={History} title={words.history} onClick={history}/>
        <Row testId="prepare-statistics" icon={ShieldCheck} title={phone.statistics} href={reportLink(event.id,"scans",true)+"&stats=1"}/>
      </Group>
      {canScan && <button className={b.pill+" "+b.primary} onClick={scan}><ScanLine size={19}/>{t("scan")}</button>}
      {dialog==="history" && <ValidationHistoryDrawer journal eventId={event.id} title={event.title} startTime={event.startTime}
        totals={data?.scans} onClose={close} onScan={canScan ? scan : undefined}/>}
    </main>;
  }
  if (desktop && admissions && !statistics) {
    const model = summaryModel(event, Date.now(), i18n.language, data);
    const words = model.copy;
    const title = desktop ? words.admissions : copy("scanTools");
    const team = entryLink(event.id, "team", "scans");
    if (dialog && desktop) return <AdmissionLookup event={event} pane={dialog==="tickets"?"search":"history"}
      show={next=>open(next==="search"?"tickets":"history")} close={close}/>;
    return <main className={b.page+" "+b.dashboard} data-testid="studio-scans" data-report="scans">
      <MobileEventNav page="scans" totals={data?.scans} backHref={back}/>
      <Trail event={event} title={title}/>
      <div className={desktop ? b.heading : b.heading + " " + s.phoneTools}>
        <div><h1>{title}</h1><small>{event.title}</small></div>
        {canScan && <button className={b.pill+" "+b.primary} type="button" onClick={scan}><ScanLine/>{t("scan")}</button>}
      </div>
      {failed ? <RequestError onRetry={retry}/> : !data ? <RequestProgress/> : <>
        <Counters model={model}/>
        <div className={b.columns}>
          {desktop ? <RecentEntries event={event} data={data} history={history} search={tickets} limit={5}/> :
            <section className={b.panel}>
              <button type="button" className={b.line} onClick={history} data-testid="flow-report-history"><i><History/></i><strong>{words.history}</strong><ChevronRight/></button>
              <button type="button" className={b.line} onClick={tickets} data-testid="flow-report-tickets"><i><Ticket/></i><strong>{words.search}</strong><ChevronRight/></button>
            </section>}
          <section className={b.panel}>
            <h2>{words.prepare}</h2>
            <Link className={b.line} href={team+"&tab=links"}><i><Link2/></i><strong>{words.links}<small>{words.scanOnly}</small></strong><ChevronRight/></Link>
            <Link className={b.line} href={team}><i><UsersRound/></i><strong>{words.staff}</strong><small>{model.members == null ? "—" : words.members(model.members)}</small><ChevronRight/></Link>
            {canScan && <Link className={b.line} href={entryLink(event.id,"offline","scans")}><i><CloudDownload/></i><strong>{words.offline}</strong><ChevronRight/></Link>}
            <button type="button" className={b.text} onClick={()=>showStatistics(true)}>{words.statistics}<ChevronRight/></button>
          </section>
        </div>
      </>}
      {dialog === "history" && !desktop && <ValidationHistoryDrawer eventId={event.id} title={event.title} startTime={event.startTime}
        totals={data?.scans} onClose={close} onScan={canScan ? scan : undefined} />}
      {dialog === "tickets" && !desktop && <StudioTickets event={event} close={close}/>}
    </main>;
  }
  if (desktop && admissions) return <DesktopScans {...{event, data, canScan, failed, retry}} back={()=>showStatistics(false)}/>;
  return <main className={s.report} data-report={view} data-testid={"studio-" + view}>
    {admissions && <MobileEventNav page="scans" />}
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
        <Link href={adminLink(event.id, "studio")}><Settings2 />{t("manageEvent")}<ChevronRight /></Link>
      </nav>
    </aside>}
    <header>
      {desktop && statistics ? <button type="button" className={s.circle} aria-label={t("back")} onClick={()=>showStatistics(false)}><ChevronLeft/></button> : exit}<div><h1>{admissions && !desktop ? phoneCopy(i18n.language.startsWith("ro")).statistics:copy(view)}</h1><p>{event.title}</p></div>
      {view === "social" && <Link className={s.circle} aria-label={copy("method")} href={how}><CircleHelp size={20} /></Link>}
      {admissions && <>
        {data?.scans.report && <OperationsFilters id="studio-report-filter" title={copy("scans")} className={s.circle}
          groups={scanReportGroups(data.scans.report, copy)} values={values} onApply={apply} />}
        {canScan && <button type="button" className={s.scan} onClick={scan}><ScanLine size={20} />{t("scan")}</button>}
      </>}
    </header>
    {!desktop && admissions && data?.scans.report && <div className={s.intervals} role="group" aria-label={copy("reportFilters")}>
      {[15,30,60].map(period=><button key={period} data-testid={"report-period-"+period} type="button" aria-pressed={query.entryMinutes===period}
        onClick={()=>apply({...values,entryMinutes:String(period)})}>{period} min</button>)}
    </div>}
    {failed ? <div>
      <RequestError onRetry={retry} />
      {Object.keys(values).length > 0 && <button type="button" className={s.how} onClick={() => apply({})}>{copy("mReset")}</button>}
    </div> : !data ? <RequestProgress /> :
      admissions ? <ScanSummary data={data} event={event} history={history} tickets={tickets} canScan={canScan} query={query} /> :
        <Social data={data} event={event} method={method} how={how} />}
    {dialog === "history" && <ValidationHistoryDrawer journal={!desktop} eventId={event.id} title={event.title} startTime={event.startTime}
      totals={data?.scans} onClose={close} onScan={canScan ? scan : undefined} />}
    {dialog === "tickets" && <StudioTickets event={event} close={close} />}
  </main>;
}

export function StudioTickets({ event, close }: { event: Event; close: () => void }) {
  return <StudioRoster event={event} close={close} />;
}

function Social({ data, event, method, how }: { data: Data; event: Event; method: boolean; how: string }) {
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
    <Link href={how} className={s.how} data-testid="studio-how">
      <CircleHelp size={18} />{t("method")}<ChevronRight size={17} />
    </Link>
  </>;
}

function ScanSummary({ data, event, canScan, history, tickets, query }: {
  data: Data; event: Event; canScan: boolean; history: () => void; tickets: () => void; query: ScanReportQuery;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: local } = useTranslation("studio");
  const { user } = useStudio();
  const { scans, chart } = data;
  const { report } = scans;
  const { gates, rejections } = scanReportScope(scans, query.gateId);
  const period = scanReportPeriod(t, query, chart.total);
  const team = entryLink(event.id, "team", "scans");
  const presence = scans.online == null ? local("assignedStaff", { count: scans.staff }) : t("teamConnected", { count: scans.online });
  const recent = useCachedClientQuery<ReadableSchema<"ValidationScanHistoryResponse"> | null>(
    !report && scans.totalScanned ? "studio:gate:" + user.properties.id + ":" + event.id + ":" + scans.totalScanned : null,
    () => ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
      params: { path: { id: event.id }, query: { scope: "all", limit: 5 } }, cache: "no-store",
    }), null,
  );
  return <>
    <section className={s.graph} data-studio-report data-testid="studio-report-chart">
      <div><strong>{t("regCount", { used: scans.totalScanned, total: scans.totalTickets })}</strong>
        {canScan && <Link href={team} data-online={!!scans.online}><UsersRound size={17} />{presence}</Link>}
      </div>
      {query.gateId && gates?.[0] && <small className={s.gateName}>{scanGateName(gates[0], t)}</small>}
      <p><strong>{chart.total}</strong> {period}</p>
      <ScanChart chart={chart} full label={t("scans") + " · " + period} />
    </section>
    <section className={s.gates}>
      {report ? <>
        <h2>{t("gateBreakdown")}{canScan && <Link href={team}>{t("railTeam")}</Link>}</h2>
        {gates?.length ? gates.map(gate => <div key={gate.id} data-testid="studio-report-gate">
          <h3>
            <span>{scanGateName(gate, t)}</span>
            <small>{t("reportRecent", { n: gate.recent, minutes: query.entryMinutes })}</small>
            <strong>{gate.total}</strong>
          </h3>
          <progress aria-label={scanGateName(gate, t)} max={scans.totalScanned || 1} value={gate.total} />
        </div>) : <p>{t("noScans")}</p>}
      </> : <>
        <h2>{t("gateTotals")}</h2>
        <h3>{t("admitted")}<strong>{scans.totalScanned}</strong></h3>
        {scans.totalTickets > 0 && <progress aria-label={t("admitted")} max={scans.totalTickets} value={scans.totalScanned} />}
        <p>{t("gateInfo")}</p>
      </>}
      {!report && <div className={s.recent}>
        <h2>{t("recent")}</h2>
        {recent.error || recent.refreshError ? <RequestError onRetry={recent.retry} /> :
          recent.pending ? <RequestProgress /> : !recent.data?.scans.length ? <p>{t("noScans")}</p> :
          recent.data.scans.map(item => <article key={item.ticketId}>
            <div>{item.ticketType}<small>{item.scannedBy?.name}</small></div>
            <CheckCircle2 size={17} /><time>{timeLabel(item.validatedAt)}</time>
          </article>)}
      </div>}
    </section>
    <section className={s.refusals}>
      <div>
        <p>{t("reportUsed")}<strong>{rejections.duplicates ?? "—"}</strong></p>
        <p>{t("reportOther")}<strong>{rejections.refusals ?? "—"}</strong></p>
      </div>
      <p>{t("rejectedHint")} {rejections.recordedSince ? t("scanSince", { date: formatEventDateShort(rejections.recordedSince) }) : t("missingRejections")}</p>
    </section>
    <div className={s.actions}>
      <button type="button" onClick={tickets}><Ticket size={20} />{local("ticketsTitle")}</button>
      <button type="button" onClick={history}><History size={20} />{scannerLabels(i18n.language.startsWith("ro")).viewHistory}</button>
    </div>
  </>;
}
