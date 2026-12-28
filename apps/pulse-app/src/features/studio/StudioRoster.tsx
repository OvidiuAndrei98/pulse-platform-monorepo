"use client";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { countLabel, entryRow, phoneCopy } from "@packages/app-core/studio/phoneEvent";
import { PhoneAccountRow } from "./AccountSections";
import settings from "@/components/profile/ProfileSettings.module.css";
import { RefreshCw } from "lucide-react";
import { Poster } from "./StudioShift";
import type { StudioOperatorStation } from "@packages/app-core/studio/operators";
import { ChevronLeft, History, Ticket, ScanLine, Search, SlidersHorizontal, X } from "lucide-react";
import type { ReadableSchema } from "@packages/api-client/client";
import { changeStudioFilter, type StudioFilterValues } from "@packages/app-core/studio/filters";
import {
  initialRegistrySelections,
  applyRegistryFilters,
  registryGroups,
  registryOptions,
  registryStatuses,
  type RegistryStatus,
  type RegistryType,
} from "@packages/app-core/studio/registry";
import { TicketRegistry } from "@/features/scanner/presentation/TicketRegistry";
import { ModalFrame } from "@/components/ui/ModalFrame";
import { useStudioDesktop } from "./useStudioDesktop";
import s from "./roster.module.css";

export function StudioRoster({
  event,
  close,
  scan,
  history, inline = false, initial,
}: {
  inline?:boolean; initial?:string;
  event: Omit<StudioOperatorStation, "desk" | "scan">;
  close(): void;
  scan?(): void;
  history?(): void;
}) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: copy } = useTranslation();
  const desktop = useStudioDesktop();
  const phoneRows = inline || !desktop;
  const [query, search] = useState("");
  const [status, tab] = useState<RegistryStatus>(initial==="checked"?"checked_in":"all");
  type Item = ReadableSchema<"TicketRegistryResponse">["tickets"][number];
  const [picked, select] = useState<Item>();
  const [empty, noResults] = useState(false);
  const [revision, refresh] = useState(0);
  const ro = i18n.language.startsWith("ro");
  const words = phoneCopy(ro);
  const [applied, apply] = useState(initialRegistrySelections);
  const previous = useRef(initial);
  useLayoutEffect(()=>{
    if (initial==="checked" && previous.current!==initial) {
      tab("checked_in");
      search("");
      apply(initialRegistrySelections);
    }
    previous.current=initial;
  },[initial]);
  const [gates, setGates] = useState<RegistryType[]>();
  const [draft, choose] = useState<StudioFilterValues>();
  const [types, setTypes] = useState<RegistryType[]>([]);
  const [total, show] = useState<{ totalTickets: number; totalScanned: number }>();
  const { values, filters } = applied[status];
  const report = useCallback((page: ReadableSchema<"TicketRegistryResponse"> | undefined) => {
    noResults(page?.tickets.length===0);
    if (!page && phoneRows) select(undefined);
    setGates(page?.gates);
    if (phoneRows && page) apply(current=>{
      const checked=current.checked_in.values;
      if (!checked.gateId && !checked.scope && !checked.minutes) return current;
      if (!page.gates) {
        const { gateId,scope,minutes,...rest }=checked;
        return applyRegistryFilters(current,"checked_in",rest,undefined);
      }
      if (checked.gateId && !(checked.gateId==="unassigned" ? page.gates.length : page.gates.some(g=>g.id===checked.gateId))) {
        const {gateId,...rest}=checked;
        return applyRegistryFilters(current,"checked_in",rest,page.gates);
      }
      return current;
    });
    if (!page) {
      show(undefined);
      setTypes([]);
      return;
    }
    show({ totalTickets: page.totalTickets, totalScanned: page.totalScanned });
    setTypes((old) => {
      const entries = new Map(old.map((item) => [item.id, item]));
      for (const type of registryOptions(page)) entries.set(type.id, type);
      return [...entries.values()];
    });
  }, [phoneRows]);
  const groups = registryGroups(types, t, status, i18n.language, gates);
  const count = Object.keys(values).length;
  const contents = <>
      <section className={s.body}>
        {inline ? <div className={s.tools}>
          <p aria-busy={!total}>
            <strong>{total ? total.totalScanned+" / "+total.totalTickets : "— / —"}</strong>
            {t("admitted")}{total?.totalTickets ? " · "+Math.round(total.totalScanned*100/total.totalTickets)+"%" : ""}
          </p>
          {scan && <button className={s.action} onClick={scan} data-testid="studio-reg-scan"><ScanLine size={17}/>{t("scan")}</button>}
        </div> : <header className={s.header}>
          <button type="button" aria-label={copy("common.back")} onClick={close}>
            <ChevronLeft size={22} />
          </button>
          <div>
            <h2>{t("regTickets")}</h2>
            <p>{event.title}</p>
          </div>
          {history && (
            <button type="button" aria-label={t("regLog")} onClick={history}>
              <History size={20} />
            </button>
          )}
        </header>}
        {inline && <div className={s.track} aria-hidden>{!!total?.totalTickets &&
          <div style={{width:Math.min(100,total.totalScanned*100/total.totalTickets)+"%"}}/>}</div>}
        {total && !inline && (
          <div className={s.metrics}>
            {!inline && <p>
              <strong>{total.totalScanned}</strong> / {total.totalTickets} {t("admitted").toLocaleLowerCase()}
              <b>
                {total.totalTickets ? Math.round((total.totalScanned / total.totalTickets) * 100) + "%" : "—"}
              </b>
            </p>}
            <progress value={total.totalScanned} max={total.totalTickets || 1} aria-label={t("admitted")} />
          </div>
        )}
        <div className={s.bar}>
          <label>
            <Search size={18} />
            <input
              aria-label={t("regSearch")}
              placeholder={t("regSearch")}
              type="search"
              maxLength={64}
              data-dialog-initial-focus={initial === "find" ? "" : undefined}
              autoFocus={initial==="find"}
              autoComplete="off"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <button
            type="button"
            aria-label={copy("common.filters")}
            data-testid="studio-reg-filter"
            onClick={() => choose(values)}
          >
            <SlidersHorizontal size={18} />
            {count > 0 && <b>{count}</b>}
          </button>
        </div>
        <div className={s.tabs}>
          {registryStatuses.map(([id, label]) => (
            <button
              type="button"
              key={id}
              data-testid={"studio-reg-" + id}
              aria-pressed={status === id}
              onClick={() => tab(id)}
            >
              {inline ? countLabel(id==="all"?(ro?"Toate":"All"):id==="unused"?(ro?"Nefolosite":"Unused"):t(label),id,total) : t(label)}
            </button>
          ))}
        </div>
        {inline && <div className={s.controls}>
          {history && <button onClick={history} data-testid="studio-reg-history"><History size={16}/>{t("regLog")}</button>}
          <button onClick={()=>{apply(applyRegistryFilters(applied,status,values,gates));refresh(n=>n+1);}} aria-label={words.refresh}><RefreshCw size={17}/></button>
        </div>}
        {inline && empty && !!total?.totalTickets && !!query.trim() && status!=="all" && <button data-testid="studio-search-all" onClick={()=>tab("all")}>{words.searchAll}</button>}
        <div className={s.rows+(phoneRows?" "+settings.surface+" "+s.phoneRows:"")} key={JSON.stringify([event.id,filters])}>
          <TicketRegistry revision={revision} eventId={event.id} query={query} filters={filters} onResult={report} renderRow={phoneRows ? row=>{
            const item=entryRow(row,ro);
            return <li key={row.ticketId}><PhoneAccountRow icon={Ticket} testId={"entry-"+row.ticketId} hideChevron
              title={item.name} detail={item.detail} value={item.time} success={!!row.validatedAt}
              image={<span className={s.person} style={item.colors}>{item.initials||<Ticket size={18}/>}</span>}
              onClick={()=>select(row)}/></li>;
          }:undefined}/>
        </div>
        {!inline && scan && (
          <button type="button" className={s.action} onClick={scan} data-testid="studio-reg-scan">
            <ScanLine size={20} />
            {t("scan")}
          </button>
        )}
      </section>
      {draft && (
        <ModalFrame open onClose={() => choose(undefined)} sheet label={copy("common.filters")} className={s.sheet}>
          <header>
            <button type="button" aria-label={copy("common.close")} onClick={() => choose(undefined)}><X size={20}/></button>
            <h2>{copy("common.filters")}<small>{inline ? words.entries : t(status === "checked_in" ? "regIn" : "regTickets")}</small></h2>
            <button type="button" onClick={() => choose({})}>{copy("common.reset")}</button>
          </header>
          <div className={s.choices} data-drawer-keyboard-scroll>
            {groups.map((g) => (
              <fieldset key={g.key}>
                <legend>{g.label}</legend>
                {g.options.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    data-testid={"studio-reg-" + g.key + "-" + opt.value}
                    aria-pressed={(draft[g.key] ?? "") === opt.value}
                    onClick={() => choose(changeStudioFilter(draft, g.key, opt.value))}
                  >
                    {opt.label}
                  </button>
                ))}
              </fieldset>
            ))}
          </div>
          <footer>
            <button
              type="button"
              data-testid="studio-reg-apply"
              className={s.action}
              onClick={() => {
                apply(applyRegistryFilters(applied, status, draft, gates));
                choose(undefined);
              }}
            >
              {t("regApply")}
            </button>
          </footer>
        </ModalFrame>
      )}
    {phoneRows && picked && <ModalFrame open sheet onClose={()=>select(undefined)} label={words.entry} className={s.sheet}>
      <header><button aria-label={copy("common.back")} onClick={()=>select(undefined)}><ChevronLeft/></button><h2>{words.entry}</h2></header>
      <div className={settings.surface+" "+s.picked}><strong>{entryRow(picked,ro).name}</strong>
        <p>{entryRow(picked,ro).detail}</p>
        <p>{entryRow(picked,ro).date || entryRow(picked,ro).time}</p>
        <code>{picked.ticketId}</code></div>
    </ModalFrame>}
  </>;
  if (inline) return <div className={s.inline} data-testid="studio-roster">{contents}</div>;
  return (
    <ModalFrame
      open
      onClose={close}
      label={t("regTickets")}
      placement="side"
      className={s.root}
      testId="studio-roster"
    >
      <aside className={s.context}>
        <Poster item={event} />
        <div aria-current="page">
          <Ticket size={20} />
          {t("regTickets")}
        </div>
        {history && (
          <button type="button" onClick={history}>
            <History size={20} />
            {t("regLog")}
          </button>
        )}
      </aside>
      {contents}
    </ModalFrame>
  );
}
