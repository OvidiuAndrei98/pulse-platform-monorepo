"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, RefreshCw, Search, Ticket, WifiOff } from "lucide-react";
import { matchEntries, scanTime, type EntryRow } from "@packages/app-core/studio/operations";
import { studioHistoryCriteria, type StudioFilterGroup, type StudioHistoryCriteria } from "@packages/app-core/studio/filters";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { ModalFrame, ModalHeader } from "@/components/ui/ModalFrame";
import { formatEventDateTime } from "@/features/events/dateFormat";
import { StudioChoice } from "./StudioChoice";
import s from "./admissions.module.css";

export function DesktopEntries({ rows, limited }: {rows: readonly EntryRow[]; limited?: boolean}) {
  const { t, i18n } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const [detail, setDetail] = useState<string>();
  const row = rows.find(item => item.ticketId === detail);
  const close = () => setDetail(undefined);
  const who = (item: EntryRow) => item.scannedBy?.name?.trim() || t("validation.historyUnknownScanner");
  const origin = (item: EntryRow) => item.source ? t("validation." + item.source) : "—";
  const by = ro ? "Validat de" : "Scanned by";
  const via = ro ? "Sursă" : "Source";
  return <div className={s.table} data-recent={limited} data-testid="studio-entry-table">
    <div><span>{ro ? "Tip bilet" : "Ticket type"}</span><span>{by}</span>
      <span>{via}</span><span>{ro ? "Ora intrării" : "Entry time"}</span></div>
    {rows.map(item => <button key={item.ticketId} type="button" onClick={()=>setDetail(item.ticketId)}>
      <strong><i>{item.source === "offline" ? <WifiOff size={15}/> : <Ticket size={15}/>}</i>{item.ticketType}</strong>
      <span>{who(item)}</span><span>{origin(item)}</span><time>{scanTime(item.validatedAt)}<ChevronRight size={14}/></time>
    </button>)}
    {row && <ModalFrame open placement="side" label={row.ticketType} onClose={close} testId="studio-entry-detail">
      <ModalHeader title={row.ticketType} description={formatEventDateTime(row.validatedAt)} onClose={close} />
      <div className={s.detail}>
        <p>{by}<strong>{who(row)}</strong></p>
        {row.scannedBy?.kind === "access" && <p>{t("validation.historyTemporaryAccess")}</p>}
        <p>{via}<strong>{origin(row)}</strong></p>
        <p>{t("validation.ticketId", {id: row.ticketId})}</p>
      </div>
    </ModalFrame>}
  </div>;
}

export function DesktopLog({ criteria, groups, rows, more, loading, failed, retry, apply, refresh }: {
  groups: readonly StudioFilterGroup[];
  criteria: StudioHistoryCriteria;
  rows: readonly EntryRow[];
  more?: () => void;
  loading: boolean;
  failed: boolean;
  retry(): void;
  apply(criteria: StudioHistoryCriteria): void;
  refresh(): void;
}) {
  const { t, i18n } = useTranslation();
  const [query, search] = useState("");
  const ro = i18n.language.startsWith("ro");
  const hint = ro ? "Caută în intrările încărcate" : "Search loaded entries";
  const filtered = matchEntries(rows, query);
  return <>
    <div className={s.tools}>
      <h2>{ro ? "Istoric intrări" : "Entry history"}</h2>
      {groups.map(g=><StudioChoice key={g.key} label={g.label} placeholder={g.label}
        value={criteria.values[g.key] ?? ""} options={g.options}
        onChange={value => apply(studioHistoryCriteria({...criteria.values, [g.key]:value}))} />)}
      <label className={s.search}><Search size={17} />
        <input type="search" autoComplete="off" placeholder={hint} aria-label={hint} value={query} onChange={e=>search(e.target.value)}/>
      </label>
      <button className={s.circle} type="button" aria-label={t("validation.historyRefresh")} disabled={loading} onClick={refresh}><RefreshCw size={17}/></button>
    </div>
    <section className={s.card}>
      {failed && <RequestError onRetry={retry}/>}
      {loading && !rows.length ? <RequestProgress/> : filtered.length ? <DesktopEntries rows={filtered}/> :
        !failed && <p>{t(query ? "studioFlow.filter.noResults" : "studioFlow.noScans")}</p>}
      {more && !failed && <button className={s.pill} type="button" disabled={loading} onClick={more}>{t("validation.historyMore")}</button>}
    </section>
  </>;
}
