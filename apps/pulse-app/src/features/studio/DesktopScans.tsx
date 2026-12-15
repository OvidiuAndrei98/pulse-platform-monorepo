"use client";


import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, CloudDownload, ScanLine, UsersRound, X } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { formatEventDateShort } from "@/features/events/dateFormat";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import type { Event } from "@/core/DataProvider";
import { entryLink } from "./edition";
import { useStudio } from "./StudioWorkspace";
import type { Operations } from "./useOperations";
import { ScanChart } from "./LiveCards";
import { DesktopEntries } from "./DesktopEntries";
import { DesktopTickets } from "./DesktopTickets";
import s from "./admissions.module.css";

type Data = NonNullable<Operations["data"]>;
type Pane = "history" | "search";
export function AdmissionLookup({event, pane, show, close}: {
  event: {id:string; title:string};
  pane: Pane;
  show(pane:Pane):void;
  close():void;
}) {
  const { t, i18n } = useTranslation("studio");
  const ro = i18n.language.startsWith("ro");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing ||
        document.querySelector('[aria-modal="true"], [role="dialog"], [role="menu"], [role="listbox"]')) return;
      if (e.target instanceof HTMLInputElement && e.target.value) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return <main className={s.page} data-testid="studio-admission-lookup">
    <header className={s.head}>
      <h1>{t("scan")}</h1><span>{event.title}</span>
      <button type="button" className={s.circle} data-testid="studio-lookup-close" aria-label={t("back")} onClick={close}><X size={20}/></button>
    </header>
    <nav className={s.tabs}>
      <button type="button" aria-pressed={pane==="search"} onClick={()=>show("search")}>{t("findTicket")}</button>
      <button type="button" aria-pressed={pane==="history"} onClick={()=>show("history")}>{ro?"Istoric intrări":"Entry history"}</button>
    </nav>
    {pane==="search" ? <DesktopTickets event={event}/> :
      <ValidationHistoryDrawer desktop eventId={event.id} title={event.title} onClose={close}/>}
  </main>;
}

export function DesktopScans({ event, data, canScan, failed, retry, back }: {
  event: Event; data?:Data; canScan:boolean; failed:boolean; retry():void; back():void;
}) {
  const { t, i18n } = useTranslation("studio");
  const ro = i18n.language.startsWith("ro");
  const [pane, show] = useState<Pane | "live">("live");
  return <main className={s.page} data-testid="studio-scans" data-report="scans">
    <header className={s.head}>
      <button type="button" className={s.circle} aria-label={t("back")} onClick={back}><ArrowLeft/></button>
      <h1>{ro?"Statistici de acces":"Entry statistics"}</h1><span>{event.title}</span>
      {canScan && <div className={s.row}>
        <Link className={s.pill} href={entryLink(event.id,"offline","scans")}><CloudDownload size={18}/>{t("offline")}</Link>
        <Link className={s.primary} href={entryLink(event.id,"scan","scans")}><ScanLine size={18}/>{t("scan")}</Link>
      </div>}
    </header>
    <nav className={s.tabs}>
      <button type="button" aria-pressed={pane==="live"} onClick={()=>show("live")}>{ro?"Activitate live":"Live activity"}</button>
      <button type="button" aria-pressed={pane==="history"} onClick={()=>show("history")}>{ro?"Istoric intrări":"Entry history"}</button>
      <button type="button" className={s.find} aria-pressed={pane==="search"} onClick={()=>show("search")}>{t("findTicket")}</button>
    </nav>
    {failed ? <RequestError onRetry={retry}/> : !data ? <RequestProgress/> :
      pane==="live" ? <Activity event={event} data={data} canScan={canScan} history={()=>show("history")}/> :
      pane==="history" ? <ValidationHistoryDrawer desktop eventId={event.id} title={event.title} onClose={()=>show("live")}/> :
      <DesktopTickets event={{id:event.id}}/>}
  </main>;
}

function Activity({data, event, canScan, history}: {data:Data; event:Event; canScan:boolean; history():void}) {
  const { t, i18n } = useTranslation(undefined,{keyPrefix:"studioFlow"});
  const {user} = useStudio();
  const {scans,chart} = data;
  const recent = useCachedClientQuery<ReadableSchema<"ValidationScanHistoryResponse"> | null>(
    scans.totalScanned ? "studio:gate:" + user.properties.id + ":" + event.id + ":" + scans.totalScanned : null,
    () => ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
      params: { path: { id: event.id }, query: { scope: "all", limit: 5 } }, cache: "no-store",
    }), null,
  );
  return <div className={s.stats}>
    <section className={s.card}>
      <div className={s.row}><h2>{t("rate")}</h2>
        {canScan && <Link href={entryLink(event.id, "team", "scans")}><UsersRound size={15}/>{scans.staff} {t(scans.staff === 1 ? "staffSingle" : "staff")}</Link>}
      </div>
      <p><strong>{chart.total}</strong> {t("period")}</p>
      <ScanChart chart={chart} overview large/>
    </section>
    <section className={s.card}>
      <h2>{t("gateTotals")}</h2>
      <p><strong>{scans.totalScanned}</strong> / {scans.totalTickets}</p>
      <progress max={scans.totalTickets || 1} value={scans.totalScanned} aria-label={t("admitted")}/>
      <div className={s.counts}>
        <p>{t("duplicates")}<b>{scans.duplicates ?? "—"}</b></p>
        <p>{t("declined")}<b>{scans.refusals ?? "—"}</b></p>
      </div>
      <small title={t("rejectedHint")}>{scans.recordedSince ? t("scanSince", {date:formatEventDateShort(scans.recordedSince)}) : t("missingRejections")}</small>
    </section>
    <section className={s.card}>
      <div className={s.row}><h2>{t("recent")}</h2><button type="button" onClick={history}>
        {i18n.language.startsWith("ro")?"Vezi istoricul":"View history"}</button></div>
      {recent.error || recent.refreshError ? <RequestError onRetry={recent.retry}/> :
        recent.pending ? <RequestProgress/> : !scans.totalScanned || !recent.data?.scans.length ? (
          <div className={s.emptyEntries} data-testid="studio-empty-entries">
            <span aria-hidden="true"><ScanLine size={26} strokeWidth={1.8}/></span>
            <strong>{t(scans.totalScanned ? "filter.noResults" : "noScans")}</strong>
            {!scans.totalScanned && <p>{t("firstCheckInHint")}</p>}
          </div>
        ) : <DesktopEntries limited rows={recent.data.scans.slice(0,4)}/>}
    </section>
  </div>;
}
