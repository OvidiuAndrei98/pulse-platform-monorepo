"use client";

import { useTranslation } from "react-i18next";
import { CalendarDays, Check, ChevronLeft, ChevronRight, FileText, Home, LockKeyhole, Megaphone,
  MicVocal, Pencil, Settings2, ShieldCheck, Ticket, TicketCheck as Tickets, type LucideIcon } from "lucide-react";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { Event } from "@/core/DataProvider";
import { adminLink, manageLink, numberText } from "./edition";
import { eventLabel } from "./StudioWorkspace";
import { EventTool } from "./EventTool";
import type { EditorProps } from "./StudioEditor";
import type { Draft, Panel } from "./editorData";
import s from "./editor.module.css";
import tool from "./tool.module.css";

type Item = {icon: LucideIcon; title:string; target:Panel; subtitle?:string; value?:string};
function changes(previous:Draft, current:Draft, t:(key:string)=>string) {
  const items:Item[] = [];
  if (["title","description","category","vibe","bannerUrl"].some(key => previous[key as keyof Draft] !== current[key as keyof Draft]))
    items.push({icon:Pencil,title:t("details"),target:"details",subtitle:previous.title !== current.title ? previous.title+" → "+current.title : t("basics")});
  if (["startTime","endTime","city","locationName","latitude","longitude","googlePlaceId"].some(key => previous[key as keyof Draft] !== current[key as keyof Draft]))
    items.push({icon:CalendarDays,title:t("date"),target:"date",subtitle:[current.startTime.replace("T"," "),current.locationName].join(" · ")});
  if (JSON.stringify(previous.lineup) !== JSON.stringify(current.lineup)) items.push({icon:MicVocal,title:t("lineup"),target:"lineup",subtitle:current.lineup.map(item => item.name).join(", ")});
  if (previous.ticketingMode !== current.ticketingMode || previous.externalTicketUrl !== current.externalTicketUrl)
    items.push({icon:Tickets,title:t("ticketsAccess"),target:"tickets",subtitle:current.externalTicketUrl || t("internal")});
  if (previous.organizerAbsorbsServiceFee !== current.organizerAbsorbsServiceFee || previous.vatPercentage !== current.vatPercentage)
    items.push({icon:Tickets,title:t("fees"),target:"tickets",value:current.vatPercentage != null ? current.vatPercentage + "%" : "—"});
  for (const ticket of current.ticketTypes) {
    const old = ticket.id && previous.ticketTypes.find(item => ticket.id === item.id);
    if (!old || JSON.stringify(old) !== JSON.stringify(ticket)) {
      const differences = [];
      if (old && old.name !== ticket.name) differences.push(old.name + " → " + ticket.name);
      if (old && old.priceRon !== ticket.priceRon) differences.push(old.priceRon + " → " + ticket.priceRon + " RON");
      if (old && (old.startSales !== ticket.startSales || old.endSales !== ticket.endSales)) differences.push(ticket.startSales.replace("T"," ") + " → " + ticket.endSales.replace("T"," "));
      items.push({icon:Ticket,title:ticket.name,target:"tickets",value:!old ? "+ " + ticket.capacity :
        old.capacity !== ticket.capacity ? old.capacity + " → " + ticket.capacity : "",subtitle:differences.join(" · ")});
    }
  }
  for (const ticket of previous.ticketTypes) if (ticket.id && current.removedTicketTypeIds?.includes(ticket.id))
    items.push({icon:Ticket,title:ticket.name,target:"tickets",value:"− " + ticket.capacity});
  const total = (value: Draft) => value.ticketTypes.reduce((sum,item) => sum + Number(item.capacity),0);
  if (total(previous) !== total(current)) items.push({icon:Tickets,title:t("capacity"),target:"tickets",value:total(previous)+" → "+total(current)});
  return items;
}

export function EditorMenu({event, initial, values, busy, error, panel, dirty, locked, go, leave, submit, validate}: EditorProps & {
  event:Event; initial:Draft; locked:boolean;
}) {
  const { t,i18n } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const { t: copy } = useTranslation("studio");
  const { t: labels } = useTranslation(undefined,{keyPrefix:"studioFlow"});
  const stats = studioEventMetrics(event);
  const state = dashboardEventCapabilities(event, Date.now());
  const pending = state.cancellationPending || state.cancelled;
  const reviewing = panel === "check";
  const n = (value?:number) => numberText(value,i18n.language);
  const back = () => !locked && reviewing ? go("menu") : leave();
  const extra = <div className={tool.summary}>
    {!event.externalTicketUrl && <>
      <div>
        <p>{copy("sold")}<strong>{n(stats.sold)}{stats.capacity != null && " / "+n(stats.capacity)}</strong></p>
        <p>{copy("revenue")}<strong>{n(stats.revenue)}{stats.revenue != null && " RON"}</strong></p>
        <p>{copy("checked")}<strong>{n(stats.scanned)}</strong></p>
      </div>
      {!!stats.capacity && stats.sold != null && <progress aria-label={copy("sold")} value={stats.sold} max={stats.capacity}/>}
    </>}
    <button className={tool.row} type="button" onClick={()=>leave(manageLink(event.id))}><Home/>{copy("overview")}</button>
    <button className={tool.row} type="button" onClick={()=>leave(adminLink(event.id))}><Settings2/>{copy("manageEvent")}</button>
    <button className={tool.row} type="button" aria-current="page" onClick={()=>go("menu")}><Pencil/>{t("edit")}</button>
    {!locked && !state.live && event.status === "published" &&
      <button className={tool.row} type="button" onClick={()=>leave("/studio/promotions?from=event&eventId="+encodeURIComponent(event.id))}><Megaphone/>{labels("mNewPromo")}</button>}
  </div>;
  const items:Item[] = reviewing ? changes(initial,values,t) : [
    {icon:Pencil,title:t("details"),target:"details",subtitle:t("basics")},
    {icon:CalendarDays,title:t("date"),target:"date",subtitle:eventLabel(event,true)},
    {icon:MicVocal,title:t("lineup"),target:"lineup",value:String(values.lineup.length)},
    {icon:Tickets,title:t("ticketsAccess"),target:"tickets",value:event.externalTicketUrl ? t("external") : n(stats.sold)+" / "+n(stats.capacity)},
  ];
  const action = locked && pending ?
    <button className={s.secondary} type="button" onClick={()=>leave(adminLink(event.id)+"&view=cancellation")}><FileText size={18}/>{t("request")}</button> :
    locked || !dirty ? <button className={s.secondary} type="button" onClick={back}><ChevronLeft size={18}/>{t("back")}</button> :
    <button type="button" className={tool.action} data-testid="studio-editor-save" disabled={busy} onClick={() => reviewing ? void submit() : validate("check")}>
      <Check size={18}/>{t(reviewing ? "save" : "check")}</button>;
  return <EventTool event={event} id="editor" title={t(locked ? "blocked" : reviewing ? "check" : "edit")} busy={busy} extra={extra} exit={back} footer={action}>
    {locked ? <div className={s.locked} data-testid="studio-editor-locked"><LockKeyhole/><strong>{t("paused")}</strong><p>{t(pending ? "locked" : "finished")}</p></div> : <>
      <div className={tool.poster}>{values.bannerUrl && <img src={values.bannerUrl} alt=""/>}
        {state.live && <span className={s.live}>{copy("live")}</span>}
        <strong>{values.title}</strong><p>{eventLabel(event)}</p>
      </div>
      <section>
        <h2>{t(reviewing ? "changes" : "change")}</h2>
        <div className={tool.box}>{items.map(({target,title,icon:Icon,subtitle,value},i)=>
          <button type="button" key={i} className={tool.row} disabled={busy} data-testid={"studio-edit-"+target} onClick={()=>go(target)}>
            <Icon/><div>{title}{subtitle && <small>{subtitle}</small>}</div>{value && <small>{value}</small>}<ChevronRight/>
          </button>)}</div>
      </section>
      {reviewing && stats.sold != null && stats.sold > 0 ? <div className={s.protected}>
        <ShieldCheck size={20}/><div>{t("sold",{count:stats.sold})}<p>{t("preserved")}</p></div></div> : <p>{t("linked")}</p>}
      {error && <p role="alert">{error}</p>}
    </>}
  </EventTool>;
}
