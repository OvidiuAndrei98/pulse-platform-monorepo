"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { useTranslation } from "react-i18next";
import { ArrowRight, Calendar, CheckCircle, ChevronRight, Circle, CloudDownload, Copy, FileText, History, Link2, Mail, MapPin, Megaphone, Pencil, ScanLine, Search, Shirt, Ticket, UsersRound, Wallet } from "lucide-react";
import { ApiClient, type ReadableSchema } from "@packages/api-client/client";
import { summaryModel, entryCurve, summaryCopy, timeLabel, loadTeamPreview, teamPreview, teamPreviewKey, type Destination } from "@packages/app-core/studio/summary";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import type { Event } from "@/core/DataProvider";
import { useCachedClientQuery } from "@/lib/useCachedClientQuery";
import { RequestError, RequestProgress } from "@/components/ui/RequestFeedback";
import { StudioEventImage } from "./StudioEventImage";
import { useStudio } from "./StudioWorkspace";
import s from "./brief.module.css";

type Model = ReturnType<typeof summaryModel>;
const icons = { scanner:ScanLine, tickets:Ticket, guests:Mail, offline:CloudDownload, scans:History, team:UsersRound, links:Link2,
  wardrobe:Shirt, finance:Wallet, edit:Pencil, duplicate:Copy, promotions:Megaphone, details:FileText };

export function Trail({event,title}:{event:Pick<Event,"title">; title:string}) {
  const {i18n}=useTranslation();
  return <nav className={s.crumb}><Link href="/studio/events" data-testid="studio-edition-back">{summaryCopy(i18n.language).events}</Link>
    <ChevronRight/><span>{event.title}</span><ChevronRight/><strong>{title}</strong></nav>;
}

export function Counters({model}:{model:Model}) {
  if(!model.state.showSales) return null;
  return <div className={s.metrics}>{model.metrics.map(({label,value,unit,hint,good},i)=>{
    const Icon=[ScanLine,Ticket,Wallet,Mail][i]!;
    return <div key={label} className={s.stat}><span className={s.caption}><Icon/>{label}</span>
      <strong className={s.num}>{value} <small>{unit}</small></strong><small className={good?s.good:undefined}>{hint}</small></div>;
  })}</div>;
}

function Curve({data,copy}:{data:StudioOperations;copy:Model["copy"]}) {
  const [hour,set]=useState(true);
  const {ticks,times,full,hasHour,path,fill,values,bucketMinutes}=entryCurve(data,hour);
  const id=useId();
  return <section className={s.panel}>
    <div className={s.heading}><h2>{copy.chart}</h2>
      <div className={s.switch}><button type="button" aria-pressed={!full} onClick={()=>set(false)}>15 min</button>
      {hasHour && <button type="button" aria-pressed={full} onClick={()=>set(true)}>{copy.hour}</button>}</div>
    </div>
    <div className={s.legend}>{copy.series(bucketMinutes)}</div>
    <div className={s.graph}>
      {ticks.map((tick,i)=><div className={s.gridLine} style={{top:i*25+"%"}} key={tick}><span>{tick}</span></div>)}
      <svg viewBox="0 0 520 160" preserveAspectRatio="none" role="img" aria-label={copy.series(bucketMinutes)+" "+values.join(", ")}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ff004f" stopOpacity=".4"/><stop offset="1" stopColor="#ff004f" stopOpacity="0"/></linearGradient></defs>
        <path d={fill} fill={"url(#"+id+")"}/><path d={path} fill="none" stroke="#ff275c" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinecap="round"/>
      </svg>
    </div>
    <div className={s.chartLabels}>{times.map((label,i)=><span key={i}>{label}</span>)}</div>
  </section>;
}

export function RecentEntries({event,data,history,search,limit=3}:{event:Event;data?:StudioOperations;history():void;search?():void;limit?:number}) {
  const {user}=useStudio();
  const {i18n}=useTranslation();
  const copy=summaryCopy(i18n.language);
  const recent=useCachedClientQuery<ReadableSchema<"ValidationScanHistoryResponse">|null>(
    data?.scans.totalScanned ? "studio:gate:"+user.properties.id+":"+event.id+":"+data.scans.totalScanned : null,
    ()=>ApiClient.instance.get("/dashboard/ticket-validation/events/{id}/scans",{params:{path:{id:event.id},query:{scope:"all",limit:5}},cache:"no-store"}),null);
  return <section className={s.panel}>
    <div className={s.heading}><h2>{search?copy.history:copy.latest}</h2>
      <button className={s.text} type="button" onClick={search||history}>{search?copy.search:copy.past}{search?<Search/>:<ArrowRight/>}</button></div>
    {recent.error||recent.refreshError ? <RequestError onRetry={recent.retry}/> : recent.pending ? <RequestProgress/> :
      !recent.data?.scans.length ? <p className={s.sub}>{copy.empty}</p> : recent.data.scans.slice(0,limit).map(item=>
      <button className={s.line} key={item.ticketId} type="button" onClick={history}>
        <i className={s.avatar}><Ticket/></i><strong>{item.ticketType}<small>{item.scannedBy?.name || item.source}</small></strong>
        <small>{timeLabel(item.validatedAt)}</small><ChevronRight/></button>)}
    {search && <button type="button" onClick={history} className={s.text}>{copy.past}<ArrowRight/></button>}
  </section>;
}

function TeamPreview({ data, model, openLinks }: { data?: StudioOperations; model: Model; openLinks(): void }) {
  const { user } = useStudio();
  const { copy, state: { internal } } = model;
  const owner = user.properties.id;
  const api = ApiClient.instance;
  const query = useCachedClientQuery(
    data ? "studio:team-preview:" + user.properties.role + ":" + teamPreviewKey(data, owner, internal) : null,
    async () => {
      if (!data) return;
      const id = data.eventId;
      return loadTeamPreview(data, owner, internal, {
        entry: () => api.get("/dashboard/ticket-validation/events/{id}/staff", { params: { path: { id } }, cache: "no-store" }),
        desk: () => api.get("/wardrobe/events/{eventId}", { params: { path: { eventId: id }, query: { includeAudit: false } }, cache: "no-store" }),
        links: () => api.get("/dashboard/ticket-validation/events/{id}/quick-access", { params: { path: { id } }, cache: "no-store" }),
      });
    }, undefined,
  );
  const { avatars, members, links } = teamPreview(data, query.refreshError ? undefined : query.data, Date.now());
  return <>
    <div className={s.info}>
      <span className={s.avatars} aria-hidden>{avatars.map(({ initials, ...colors }, index) =>
        <span key={index} className={s.avatar} style={colors}>{initials}</span>)}</span>
      <small>{members == null ? (query.pending ? "…" : "—") : copy.members(members)}</small>
    </div>
    {internal && <button type="button" className={s.line} onClick={openLinks}>
      <i><Link2/></i><strong>{copy.links}<small>{copy.scanOnly}</small></strong>
      <small>{links ?? (query.pending ? "…" : "—")}</small><ChevronRight/>
    </button>}
  </>;
}

export function EventBrief({event,data,prepared,status,bannerActions,go,readOnly}:{event:Event;data?:StudioOperations;prepared?:boolean;status:string;bannerActions:ReactNode;go(to:Destination):void;readOnly:boolean}) {
  const {i18n}=useTranslation();
  const {now}=useStudio();
  const model=summaryModel(event,now,i18n.language,data,prepared);
  const {state,copy}=model;
  const enabled=(to:Destination)=>!readOnly || (to!=="edit" && to!=="promotions");
  const link=(to:Destination,label:string)=><button type="button" onClick={()=>go(to)} className={s.text}>{label}<ArrowRight/></button>;
  const lines=(items:Model["checks"])=>items.filter(({to})=>enabled(to)).map(({to,label,done,note})=>{
    const Icon=done==null?icons[to]:done?CheckCircle:Circle;
    return <button key={to} className={s.line} type="button" onClick={()=>go(to)}><i><Icon/></i><strong>{label}</strong>
      <small className={done?s.good:undefined}>{note??(done==null?"":done?copy.ready:copy.open)}</small><ChevronRight/></button>;
  });
  return <>
    <Trail event={event} title={copy.summary}/>
    <div className={s.banner}>
      <div className={s.poster}><StudioEventImage src={event.bannerUrl}/></div>
      <div className={s.row}>
        <span className={s.status+" "+(state.live?s.good:"")}>{state.live?"Live":status}</span>
        <span className={s.desk}>{model.subtitle}</span>
        <div className={s.bannerActions}>{bannerActions}</div>
      </div>
      <h1>{event.title}</h1>
      <div className={s.meta}>{model.venue && <span><MapPin/>{model.venue}</span>}<span><Calendar/>{model.stamp}</span></div>
    </div>
    <div className={s.heading}><h2 className={s.desk}>{model.heading}</h2><div className={s.actions}>
      {model.actions.filter(({to})=>enabled(to)).map(({to,label},i)=>{
        const Icon=icons[to];
        return <button type="button" key={to} data-testid={to==="edit"?"studio-mEdit":undefined} className={s.pill+" "+(!i?s.primary:"")} onClick={()=>go(to)}><Icon/>{label}</button>;
      })}
    </div></div>
    <Counters model={model}/>
    <div className={s.columns}>
      {state.live ? <>
        <div className={s.stack}>
          {state.internal && (data ? <Curve data={data} copy={copy}/> : <RequestProgress/>)}
          {state.internal ? <RecentEntries event={event} data={data} history={()=>go("scans")}/> : <section className={s.panel}><h2>{model.eventLabel}</h2>{lines(model.shortcuts)}</section>}
        </div>
        <div className={s.stack}>
          <section className={s.panel}><div className={s.heading}><h2>{copy.wardrobe}</h2>{link("wardrobe",copy.open)}</div>
            <div className={s.info}><strong className={s.num}>{model.free} <small>{copy.free}</small></strong><small>{model.occupied} {copy.occupied}</small></div>
            <div className={s.meter}><span style={{width:100*model.occupancy+"%"}}/></div></section>
          <section className={s.panel}><div className={s.heading}><h2>{copy.team}</h2>{link("team",copy.viewTeam)}</div>
            <TeamPreview data={data} model={model} openLinks={()=>go("links")}/>
          </section>
          {state.internal && <section className={s.panel}><h2>{copy.quick}</h2>{lines([...(readOnly?[]:[{to:"guests" as const,label:copy.invite}]),{to:"tickets",label:copy.order}])}</section>}
        </div>
      </> : <>
        <section className={s.panel}><h2>{model.checklist}</h2>{lines(model.checks)}</section>
        <section className={s.panel}><h2>{model.eventLabel}</h2>{lines(model.shortcuts)}</section>
      </>}
    </div>
  </>;
}
