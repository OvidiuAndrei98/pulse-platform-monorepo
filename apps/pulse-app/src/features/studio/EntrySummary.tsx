"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { History } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { STUDIO_OPERATIONS_PATH, type StudioOperations } from "@packages/app-core/studio/operations";
import type { ValidationEvent } from "@/core/DataProvider";
import { gateClock } from "@/features/scanner/presentation/ScannerResultFeedback";
import { reportLink } from "./edition";
import { useStudio } from "./StudioWorkspace";
import { usePathname } from "next/navigation";
import s from "./entry.module.css";

type Totals = { totalScanned: number; totalTickets: number };
type Recent = ReadableSchema<"ValidationScanHistoryResponse">["scans"];

export function EntrySummary({ event, active, totals, history, online }: {
  event: ValidationEvent; active: boolean; totals?: Totals; history(): void; online: boolean;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const ro = i18n.language.startsWith("ro");
  const studio = usePathname() === "/studio/scan";
  const [recent, show] = useState<Recent>();
  const [scans, group] = useState<StudioOperations["scans"]>();
  const id = event.id;
  // Refresh only the visible side panel. Combine short bursts of admissions.
  useEffect(() => {
    if (!active || !totals) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      const request = { signal, cache: "no-store" as const };
      if (totals.totalScanned) {
        void ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans", {
          ...request, params: { path: { id }, query: { scope: "all", limit: 4 } },
        }).then(page => { if (!signal.aborted) show(page.scans); }).catch(() => { if (!signal.aborted) show(undefined); });
      } else show([]);
      if (event.canManage) {
        void ApiClient.instance.get(STUDIO_OPERATIONS_PATH, { ...request, params: { path: { id } } })
          .then(data => { if (!signal.aborted && data.eventId === id) group(data.scans); })
          .catch(() => { if (!signal.aborted) group(undefined); });
      }
    }, 850);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, id, totals?.totalScanned, totals?.totalTickets, event.canManage]);
  return <section className={s.summary}>
    <h2>{t("gateTotals")}</h2>
    <p className={s.count}>{totals ? <><strong>{totals.totalScanned}</strong> / {totals.totalTickets}</> : "—"}</p>
    {totals && <progress aria-label={t("admitted")} max={totals.totalTickets || 1} value={totals.totalScanned} />}
    <p>{ro ? "Intrări confirmate din bilete și invitații eligibile" : "Confirmed entries out of eligible tickets and invitations"}</p>
    {online && event.canManage && studio && scans && <Categories id={id} scans={scans} />}
    <h2>{t("recent")}</h2>
    {!online || !recent ? <p>—</p> : !recent.length ? <p>{t("noScans")}</p> : recent.map(scan =>
      <div key={scan.ticketId}>{scan.ticketType}<time>{gateClock(scan.validatedAt, ro)}</time></div>)}
    <button type="button" disabled={!online} onClick={history}><History size={17} />{t("regLog")}</button>
    {event.canManage && online && <Link href={reportLink(id, "scans")}>{t("railScans")}</Link>}
  </section>;
}

function Categories({ id, scans }: { id: string; scans: StudioOperations["scans"] }) {
  const { events } = useStudio();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const types = events.find(item => item.id === id)?.ticketTypes;
  const ro = i18n.language.startsWith("ro");
  return <>
    <h2>{ro ? "Categorii" : "Categories"}</h2>
    {scans.byType?.map(row => <Category key={row.ticketTypeId}
      name={types?.find(type => type.id === row.ticketTypeId)?.name ?? (ro ? "Bilete" : "Tickets")}
      used={row.validated} total={row.sold} />)}
    {scans.invitations && <Category name={ro ? "Invitații" : "Invitations"}
      used={scans.invitations.used} total={scans.invitations.issued} />}
    <div>{t("duplicates")}<strong>{scans.duplicates ?? "—"}</strong></div>
    <div>{t("declined")}<strong>{scans.refusals ?? "—"}</strong></div>
  </>;
}


function Category({name,used,total}:{name:string;used:number;total:number}) {
  return <div className={s.category}>
    <span>{name}</span>
    <progress aria-label={name} value={used} max={total||1}/>
    <strong>{used} / {total}</strong>
  </div>;
}
