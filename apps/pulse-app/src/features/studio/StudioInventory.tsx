"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Clock3, History, PackageOpen, RefreshCw, Search, Shirt } from "lucide-react";
import {
  actionLabel, itemsText, wardrobeListPath, wardrobeText, type Deposit, type Overview,
  type Request, type WardrobeEvent, type Zone,
} from "@packages/app-core/wardrobe/model";
import { wardrobePlaceGrid, wardrobePlaceText, withWardrobePlaces } from "@packages/app-core/wardrobe/inventory";
import { studioWardrobeCriteria as criteria, studioWardrobeFilterGroups, type StudioFilterValues, type StudioWardrobeView as View } from "@packages/app-core/studio/filters";
import { startVisiblePolling } from "@/lib/visiblePolling";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { FinanceFilters } from "@/app/dashboard/finance/FinanceFilters";
import { formatEventDateShort, formatEventTime } from "@/features/events/dateFormat";
import { Poster } from "./StudioShift";
import { StudioDock } from "./StudioWorkspace";
import archiveStyle from "./archive.module.css";
import { manageLink } from "./edition";
import { useStudioDesktop } from "./useStudioDesktop";
import { StudioChoice } from "./StudioChoice";
import s from "./inventory.module.css";

type Selection = { q:string; values:StudioFilterValues; pages:string[] };
export type InventoryState = Partial<Record<View,Selection>>;
type Props = {
  event:WardrobeEvent; mode:View; archive:boolean; request:Request; owner:boolean; initial:Overview;
  state:InventoryState; change(values:InventoryState):void; select(row:Deposit):void; exit():void;
};
type Page = { path:string; data?:Overview; error?:boolean };
const blank: Selection = {q:"",values:{},pages:[]};

function InventoryPlaces({data, zone, ro, chooseZone, select, search}: {
  data:Overview; zone:Zone; ro:boolean; chooseZone(id:string):void; select(row:Deposit):void; search(number:string):void;
}) {
  const [page, show] = useState("0");
  const grid = wardrobePlaceGrid(data,zone,page);
  const text = wardrobePlaceText(ro);
  return <div className={s.places} data-testid="studio-places" data-multiple={data.zones.length > 1 || undefined}>
    <div className={s.zone}>
      {data.zones.length > 1 ?
        <StudioChoice testId="studio-place-zone" placeholder={text.zone} value={zone.id} onChange={chooseZone}
          options={data.zones.map(z=>({value:z.id,label:z.name}))}/> : <h2>{zone.name}</h2>}
      {grid?.items != null && <span>{text.items(grid.items)}</span>}
    </div>
    {!grid ? <p>{text.unavailable}</p> : <>
      {grid.ranges.length > 1 && <StudioChoice testId="studio-place-range" placeholder={text.range}
        value={grid.range.value} options={grid.ranges} onChange={show}/>}
      <div className={s.grid} style={{gridTemplateColumns:"repeat("+grid.columns+",minmax(0,1fr))"}}>
        {grid.places.map(({number,state,row})=>
          <button type="button" key={number} data-testid={"studio-place-"+number} data-state={state}
            aria-label={number+" · "+text.state(state)} disabled={state==="free" || state==="closed"}
            onClick={()=>row ? select(row) : search(number)}>{number}</button>)}
      </div>
      <div className={s.legend} aria-live="polite">{grid.legend.map(({state,count})=>
        <span key={state} data-state={state}>{count} {text.state(state,count)}</span>)}</div>
    </>}
  </div>;
}

function useInventory(request:Request, path:string, id:string, denied:()=>void, watch:boolean) {
  const [page, publish] = useState<Page>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!path) { publish(undefined); return; }
    const controller = new AbortController();
    const {signal} = controller;
    let fetching = false;
    async function read() {
      if (fetching || signal.aborted || document.hidden) return;
      fetching = true;
      try {
        const data = await request<Overview>(path,{signal});
        if (!signal.aborted) {
          if (data.eventId !== id) throw new Error("WRONG_EDITION");
          publish({path,data});
        }
        return true;
      } catch (reason) {
        if (!signal.aborted) {
          publish({path,error:true});
          if ([401,403].includes((reason as {status:number})?.status)) denied();
        }
        return false;
      } finally { fetching = false; }
    }
    const timer = setTimeout(()=>void read(),180);
    const stop = watch ? startVisiblePolling(read,15000) : undefined;
    return () => { controller.abort(); clearTimeout(timer); stop?.(); };
  },[path,id,request,denied,watch,attempt]);
  return {page:page?.path === path ? page : undefined, retry:()=>retry(n=>n+1)};
}

export function StudioInventory({event, mode, archive, request, owner, initial, state, change, select, exit}:Props) {
  const { t,i18n } = useTranslation("studio");
  const ro = i18n.language.startsWith("ro");
  const text = wardrobeText(ro);
  const places = wardrobePlaceText(ro);
  const phone = !useStudioDesktop() && !archive;
  const search = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<View>(mode);
  const [restricted, restrict] = useState(false);
  const denied = useCallback(()=>restrict(true),[]);
  const history = view === "history";
  const unclaimed = view === "unclaimed";
  const current = state[view] ?? blank;
  const {q,values,pages} = current;
  const [draft, preview] = useState<StudioFilterValues>();
  const lastPreview = useRef<StudioFilterValues | undefined>(undefined);
  const closePreview = useCallback(()=>{ lastPreview.current = undefined; preview(undefined); },[]);
  const filters = (values:StudioFilterValues, cursor?:string) => withWardrobePlaces(criteria(view,q,values,cursor),phone);
  const applied = filters(values,pages.at(-1));
  const path = wardrobeListPath(event.id,applied);
  const trial = draft && wardrobeListPath(event.id,filters(draft));
  const result = useInventory(request,restricted ? "" : path,event.id,denied,true);
  const pending = useInventory(request,!restricted && trial && trial !== path ? trial : "",event.id,denied,false);
  const rerun = useRef<()=>void>(()=>{});
  rerun.current = trial === path ? result.retry : pending.retry;
  const onPreview = useCallback((candidate:StudioFilterValues) => {
    if (candidate === lastPreview.current) rerun.current();
    else { lastPreview.current = candidate; preview(candidate); }
  },[]);
  const data = result.page?.data;
  const zone = applied.places && data && (values.zoneId ? data.zones.find(z=>z.id===values.zoneId) : data.zones[0]);
  const zones = useRef(initial.zones);
  useEffect(()=>{ if (data) zones.current = data.zones; },[data]);
  const count = (value?:Overview) => history ? value?.matchedAudit : value?.matchedDeposits;
  const total = count(data);
  const found = phone && !history && q.trim() && total != null ? places.found(total) : undefined;
  const next = history ? data?.nextAuditCursor : data?.nextCursor;
  function changeState(patch:Partial<Selection>) {
    change({...state,[view]:{...current,pages:[],...patch}});
    window.scrollTo({top:0});
  }
  function navigate(next:View) { preview(undefined);setView(next);window.scrollTo({top:0}); }
  const name = (key:View) => t(key === "history" ? "journal" : key === "stored" ? "stock" : "unclaimed");
  const groups = studioWardrobeFilterGroups(view,i18n.language,data?.zones ?? zones.current);
  const inventory = archive ? "unclaimed" : "stored";
  const back = <button type="button" className={s.back} aria-label={t("back")} data-testid="studio-inventory-back"
    onClick={phone && history && !restricted ? ()=>navigate("stored") : exit}><ChevronLeft/></button>;
  const refresh = <button type="button" className={s.back} aria-label={text.refresh} onClick={result.retry}><RefreshCw size={17}/></button>;
  const tabs = <nav>
    {archive && owner && <Link href={manageLink(event.id,"studio-events")}>{t("resultsTitle")}</Link>}
    <button type="button" data-testid="studio-list-stock" aria-pressed={!history} onClick={()=>navigate(inventory)}>
      {archive ? <PackageOpen/> : <Shirt/>}{name(inventory)}
    </button>
    <button type="button" data-testid="studio-list-history" aria-pressed={history} onClick={()=>navigate("history")}><Clock3/>{name("history")}</button>
    {archive && owner && <Link href={"/studio/editor?template="+encodeURIComponent(event.id)+"&from=event"}>{t("template")}</Link>}
  </nav>;
  if (restricted) return <main className="p-6 space-y-4">{back}<p role="alert">{text.access}</p></main>;
  return <main className={s.page} data-phone={phone || undefined} data-testid={"studio-inventory-"+view}>
    {!phone && <aside><Poster item={{...event,locationName:event.location}}/>{back}{tabs}</aside>}
    <section>
      <header>{back}<div><h1>{phone && !history ? places.title : name(view)}</h1><p>{event.title}</p></div>
        {phone && !history ? <button type="button" className={s.back} data-testid="studio-place-history"
          aria-label={name("history")} onClick={()=>navigate("history")}><History size={20}/></button> : refresh}
      </header>
      {!phone && tabs}
      <FinanceFilters key={view} testPrefix="inventory" subtitle={history ? t("journal") : t("cloakroom")}
        searchRef={search} query={q} placeholder={phone && !history ? places.search : t(history ? "auditSearch" : "deskSearch")} groups={groups} values={values}
        onApply={values=>changeState({values})} onSearch={term=>changeState({q:term.slice(0,100)})}
        onPreview={onPreview} onCancelPreview={closePreview} count={candidate=>{
          const criteriaPath = wardrobeListPath(event.id,filters(candidate));
          const currentPage = criteriaPath === path ? result.page : pending.page;
          if (!currentPage || currentPage.path !== criteriaPath) return "loading";
          return count(currentPage.data) ?? "error";
        }}/>
      {result.page?.error ? <RequestError onRetry={result.retry}/> : !data ? <RequestProgress/> : <>
        {zone && <InventoryPlaces key={zone.id} data={data} zone={zone} ro={ro} select={select}
          chooseZone={zoneId=>changeState({values:{...values,zoneId}})} search={q=>changeState({q})}/>}
        {(!zone || data.zones.length > 1) && <h2 aria-live="polite">
          {found ?? (unclaimed ? text.unclaimedSummary(data.unclaimedCount,data.unclaimedItems) : name(view))}
          {!found && total != null && <small>{total}</small>}</h2>}
        {history ? data.audit.map(entry => <article key={entry.id} className={s.row}>
          <div>{actionLabel(entry.action,ro,entry.details.approved)}<p>{entry.actor || text.unknown}
            {entry.details.items && " · "+itemsText(entry.details.items,ro)}</p>
            {entry.details.reason && <small>{entry.details.reason}</small>}</div>
          <time>{formatEventDateShort(entry.at)} · {formatEventTime(entry.at)}</time>
        </article>) : data.deposits.map(row =>
          <button type="button" key={row.id} className={s.row} data-testid="studio-stock-row" onClick={()=>select(row)}>
            <span>{row.number}</span><div>{row.customerName || text.unknown}<p>{itemsText(row.remaining,ro)}{(!phone || data.zones.length > 1) && " · "+row.zoneName}</p>
              {row.status === "reserved" && <small>{text.reserved}</small>}</div>
            <time>{formatEventTime(row.storedAt ?? row.createdAt)}</time><ChevronRight size={16}/>
          </button>)}
        {!found && !(history ? data.audit : data.deposits).length && <p role="status">{t("noResults")}</p>}
        <footer>
          {pages.length > 0 && <button type="button" data-testid="studio-list-prev" onClick={()=>changeState({pages:pages.slice(0,-1)})}><ChevronLeft/>{t("back")}</button>}
          {phone && !history && refresh}
          {next && <button type="button" data-testid="studio-list-next" onClick={()=>changeState({pages:[...pages,next]})}>{text.next}<ChevronRight/></button>}
        </footer>
        {unclaimed && <p>{t("limitedRecovery")}</p>}
        {history && <p>{text.retentionHint}</p>}
      </>}
    </section>
    {zone && <div className={s.find}><button type="button" data-testid="studio-place-find"
      onClick={()=>{window.scrollTo({top:0});search.current?.focus();}}><Search size={20}/>{places.find}</button></div>}
    {archive && owner && <div className={archiveStyle.dock}><StudioDock selection="events"/></div>}
  </main>;
}
