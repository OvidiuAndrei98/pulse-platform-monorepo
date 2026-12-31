"use client";

import { Activity, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ChevronLeft, CircleAlert, Copy, Megaphone, Pencil, Share2, Star } from "lucide-react";
import { phoneCopy, phonePage, phoneParent, phoneTab, runningOrder, type PhonePage } from "@packages/app-core/studio/phoneEvent";
import { editionSummary } from "@packages/app-core/studio/editionSummary";
import { desktopCopy, availableSections, teamInitials } from "@packages/app-core/studio/desktopEvent";
import { studioEdition } from "@packages/app-core/studio/flow";
import { summaryModel, type SummaryTarget } from "@packages/app-core/studio/summary";
import { EventOrders } from "./EventOrders";
import { EventBrief } from "./EventBrief";
import { VenueStatus } from "./VenueStatus";
import b from "./brief.module.css";
import { dashboardEventStatus } from "@packages/app-core/events/dashboardEvents";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { MobileEventNav, useStudio } from "./StudioWorkspace";
import { externalHistoryState } from "@/lib/navigation/state";
import { mobileSummaryPhase } from "@packages/app-core/studio/liveSummary";
import { useOperations } from "./useOperations";
import { deskLink, editLink, editionOrigin, entryLink, numberText, reportLink } from "./edition";
import { DesktopTickets } from "./DesktopTickets";
import { StudioCancellation, StudioUpdates } from "./StudioPublishing";
import { StudioGuests } from "./StudioGuests";
import type { ManagementPart } from "./StudioManage";
import { PhoneAccountGroup as Group, PhoneAccountRow as Row } from "./AccountSections";
import { StudioEventImage } from "./StudioEventImage";
import { StudioRoster } from "./StudioRoster";
import type { useStudioCancellation } from "./useStudioCancellation";
import { ValidationHistoryDrawer } from "@/features/scanner/presentation/ValidationHistoryDrawer";
import s from "./phoneEvent.module.css";

type Props = ManagementPart & {
  request: ReturnType<typeof useStudioCancellation>["request"];
  canCancel: boolean;
  promotion?: string;
};

export function PhoneEvent({ request, canCancel, promotion, ...part }: Props) {
  const { event, readOnly, busy } = part;
  const { id } = event;
  const { t, i18n } = useTranslation("studio");
  const { t: copy } = useTranslation(undefined, { keyPrefix: "studioFlow" });
  const { t: labels } = useTranslation();
  const ro = i18n.language.startsWith("ro");
  const ui = desktopCopy(ro);
  const title = phoneCopy(ro);
  const { now } = useStudio();
  const state = studioEdition(event, now);
  const checking = state.editable && !request.data && (request.pending || request.refreshing);
  const { data, failed, retry, prepared, pending } = useOperations(event, state.canScan ? "summary" : undefined, mobileSummaryPhase(state));
  const model = summaryModel(event,now,i18n.language,data,prepared && !pending);
  const params = useSearchParams();
  const router = useRouter();
  const page = phonePage(state, params.get("section"), params.get("view"));
  const tab = phoneTab(page);
  const positions = useRef<Partial<Record<PhonePage,number>>>({});
  useLayoutEffect(()=>{
    if (!tab) return;
    const restore = () => window.scrollTo({top:positions.current[page] ?? 0,behavior:"instant"});
    restore();
    const save = () => {positions.current[page] = window.scrollY;};
    window.addEventListener("scroll",save,{passive:true});
    return () => window.removeEventListener("scroll",save);
  },[page,tab]);
  const [history, showHistory] = useState(false);
  const [expanded, expand] = useState(false);
  const [loadedSales, loadSales] = useState(tab === "tickets");
  const [loadedEntries, loadEntries] = useState(tab === "entries");
  const edit = editLink(id, "event") + "&origin=" + editionOrigin(params.get("from")) + "&returnTab=" + page;
  const status = state.live ? ui.live : state.prepare && event.status === "published" ? t("upcoming") : labels(dashboardEventStatus(event,now));
  const sections = availableSections(state);

  useEffect(() => {
    if (page === "social" || page === "method") {
      router.replace(reportLink(id, page, true) + "&returnTab=details");
    }
  }, [page, id, router]);

  function visit(key:PhonePage, replace = false) {
    if (busy) return;
    if (key === "social" || key === "method") return router.push(reportLink(id,key,true) + "&returnTab=details");
    const updated = new URLSearchParams(params.toString());
    updated.set("section",key);
    updated.delete("view");
    if (phoneTab(key) === "tickets") loadSales(true);
    if (phoneTab(key)==="entries") loadEntries(true);
    if (key==="checked" || key==="find") positions.current[key]=0;
    const prior = externalHistoryState();
    if (replace) {
      updated.delete("via");
      window.history.replaceState(prior, "", "?" + updated);
    }
    else window.history.pushState({...prior, studioParent:id}, "", "?" + updated);
    if (!phoneTab(key)) window.scrollTo(0,0);
  }
  function exit() {
    if (busy) return;
    if (window.history.state?.studioParent === id) return router.back();
    if (params.get("via")==="scans") return router.replace(reportLink(id,"scans",true));
    visit(phoneParent(page), true);
  }

  const ops = entryLink(id, "team", "event");
  const scans = reportLink(id, "scans", true);
  const desk = deskLink(id, true);
  const offline = entryLink(id, "offline", "event");
  function go(to:SummaryTarget) {
    if (busy) return;
    if (to === "editDetails" || to === "editTickets") {
      if (!readOnly) router.push(edit + "&via=preparation&section=" + (to === "editDetails" ? "details" : "tickets"));
      return;
    }
    if (to === "addMember") {
      if (!readOnly) router.push(ops + "&section=add-member");
      return;
    }
    if (to==="details") return visit("details");
    if (to==="guests"||to==="tickets") return visit(to === "tickets" ? "orders" : "guests");
    router.push(({team:ops,links:ops+"&tab=links",scans,wardrobe:desk,offline,edit,
      scanner:entryLink(id,"scan","event"),finance:"/studio/finance?eventId="+encodeURIComponent(id),
      promotions:promotion??"/studio/promotions?from=event&eventId="+encodeURIComponent(id),
      duplicate:"/studio/editor?template="+encodeURIComponent(id)+"&from=event"})[to]);
  }
  const tool = {...part, exit, extra:undefined};
  const trouble = request.error || request.refreshError ? <RequestError onRetry={request.retry}/> : null;
  if (page === "method" || page === "social" ||
    (page === "cancellation" && !request.data && (request.pending || request.refreshing))) return <RequestProgress/>;
  if (page === "cancellation" && canCancel) return <StudioCancellation {...tool} current={request.data} refresh={request.retry}/>;
  const info = editionSummary(event,"overview",i18n.language,copy,now);
  const artists = runningOrder(event.lineup ?? [],event.startTime);
  const showDetails = page!=="updates" && !tab && page !== "codes" && page !== "guests" && page !== "new-invite" && page !== "types";
  const editTypes = readOnly ? undefined : () => router.push(edit + "&section=tickets");
  const scan = state.canScan ? () => go("scanner") : undefined;
  const back = <button type="button" className={s.back} aria-label={copy("goBack")} onClick={exit}><ChevronLeft/></button>;
  const guestPage = page==="guests" || page==="new-invite" || page==="codes";
  const ownLayout=guestPage || page==="updates";
  return <div role={ownLayout ? undefined : "main"} className={ownLayout ? undefined : b.page} data-testid="studio-edition" data-report="edition" data-studio-busy={busy}>
    {tab && <MobileEventNav page={tab === "entries" ? "summary" : tab} phonePage={tab} disabled={busy}
      onTab={value=>{if(value!==tab) visit(value,true);}} onBack={page==="checked" || page==="find" || page==="orders" ? exit : undefined}/>}
    {trouble}
    <div className={ownLayout ? undefined : b.dashboard}>
      {(!!tab || page==="updates") && <Activity mode={page==="summary"?"visible":"hidden"}>
        <EventBrief event={event} data={data} prepared={prepared && !pending} status={status} go={go}
          readOnly={readOnly} checking={checking} pending={pending} failed={failed} history={()=>visit("checked")}
          discounts={()=>visit("codes")} invites={create => visit(create ? "new-invite" : "guests")}
          bannerActions={<>
            {sections.includes("updates") && <button className={b.edit} data-testid="event-tab-updates" onClick={()=>visit("updates")}>{title.updates}</button>}
            {state.live && checking && <button className={b.edit} disabled><Pencil size={15}/>{model.copy.edit}</button>}
            {state.live && !readOnly && <Link className={b.edit} href={edit} data-testid="studio-mEdit"><Pencil size={15}/>{model.copy.edit}</Link>}
          </>}/>
        {failed && <RequestError onRetry={retry}/>}
      </Activity>}
      {page==="updates" && <StudioUpdates {...tool}/>}
      {(tab==="entries" || loadedEntries) && (state.canInspectTickets || state.canPrepare) && state.internal && <Activity mode={tab==="entries"?"visible":"hidden"}>
        <StudioRoster inline initial={tab==="entries"?page:undefined} event={{...event,bannerUrl:event.bannerUrl ?? undefined}} scan={scan} close={exit} history={()=>showHistory(true)}/>
      </Activity>}
      {tab==="entries" && history && <ValidationHistoryDrawer journal eventId={id} title={event.title}
        startTime={event.startTime} onClose={()=>showHistory(false)} onScan={scan}/>}
      {(tab==="tickets" || loadedSales) && state.showSales && <Activity mode={tab==="tickets"?"visible":"hidden"}>
        <EventOrders event={event} data={data} stamp={model.stamp} edit={editTypes} invites={()=>visit("guests")}
          phone={visit} focusSearch={page==="orders"} refresh={retry}>
          <DesktopTickets event={event} editTypes={editTypes}/>
        </EventOrders>
      </Activity>}
      {page === "types" && <><div className={s.header}>{back}<h2>{title.tickets}</h2></div><EventOrders types phone={visit} event={event} data={data} stamp={model.stamp} edit={editTypes} invites={()=>visit("guests")} refresh={retry}><DesktopTickets event={event} editTypes={editTypes}/></EventOrders></>}
      {guestPage && (request.pending ? <RequestProgress/> :
        <StudioGuests key={page} {...tool} invitations={page!=="codes"} startInvite={page==="new-invite" && (!readOnly || checking)}/>)}
      {showDetails && <>
        <header className={s.header}>{back}<div><h2>{title.details}</h2><small>{model.stamp}</small></div>
          {!readOnly && <Link href={edit} className={s.edit}>{model.copy.edit}</Link>}</header>
        <div className={b.banner+" "+b.phoneBanner} style={{minHeight:184,alignContent:"space-between"}}>
          <div className={b.poster}><StudioEventImage src={event.bannerUrl}/></div>
          <span className={b.status+" "+(state.live?b.good:"")} style={{justifySelf:"start"}}>{state.live?"Live":status}</span>
          <div><h1>{event.title}</h1>{model.venue}</div>
        </div>
        <VenueStatus event={event} readOnly={readOnly}/>
        {(info.metadata || info.description) && <div className={s.description}><small>{info.metadata}</small>{info.description}</div>}
        {(artists.length>0 || !readOnly) && <div className={s.lineup}>
          <div className={b.heading}><h2>{title.lineup}</h2>{!readOnly &&
            <Link data-testid="studio-edit-lineup" href={edit+"&section=lineup"} className={b.text}>{ui.editLineup}</Link>}</div>
          <div className={artists.length<=3 ? s.portraits : s.list}>
            {artists.slice(0, expanded?undefined:5).map((a,i)=><div key={a.id ?? i}>
              <div aria-hidden>{a.imageUrl ? <StudioEventImage src={a.imageUrl}/> : teamInitials(a.name)}</div>
              <strong>{a.name} {a.isHeadliner && <Star size={15} color="#ffca64"/>}</strong>
              <span>{[a.performanceTime,a.stage].filter(Boolean).join(" · ")}</span></div>)}
          </div>
          {artists.length>5 && !expanded && <button className={b.text} onClick={()=>expand(true)}>{title.more}</button>}
          {artists.some(a=>a.performanceTime) && <small>{title.local}</small>}
        </div>}
        <Group>
          <div className={s.metrics}>{info.metrics?.map(([label,value],i)=><div key={label}><small>{label}</small>
            <strong>{i===2 && data ? numberText(data.scans.totalScanned,i18n.language) : value}</strong></div>)}</div>
          {sections.includes("social") && <Row testId="event-tab-social" icon={Share2} title={title.social} onClick={()=>visit("social")}/>}
        </Group>
        {(promotion || state.canUseTemplate) && <Group>
          {promotion && <Row testId="studio-promote" icon={Megaphone} title={t("promote")} href={promotion}/>}
          {state.canUseTemplate && <Row testId="studio-template" icon={Copy} title={t("template")} onClick={()=>go("duplicate")}/>}
        </Group>}
        {canCancel && <Group><Row testId="studio-mCancel" danger icon={CircleAlert} title={copy(request.data?"mRequest":"mCancel")} onClick={()=>visit("cancellation")}/></Group>}
      </>}
    </div>
  </div>;
}
