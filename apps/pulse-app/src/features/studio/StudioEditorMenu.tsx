"use client";

import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronLeft, ChevronRight, FileText, LockKeyhole,
  MicVocal, Pencil, ShieldCheck, Ticket, TicketCheck as Tickets, type LucideIcon } from "lucide-react";
import { dashboardEventCapabilities, studioEventMetrics } from "@packages/app-core/events/dashboardEvents";
import type { Event } from "@/core/DataProvider";
import { adminLink, numberText } from "./edition";
import { useStudioDesktop } from "./useStudioDesktop";
import { sameEditorValues } from "@packages/app-core/events/editorSections";
import { accessFields, accessSummary, scheduleChanged } from "@packages/app-core/events/accessSchedule";
import { EventTool } from "./EventTool";
import type { EditorProps } from "./StudioEditor";
import type { Draft, Panel } from "./editorData";
import s from "./editor.module.css";
import tool from "./tool.module.css";

type Item = {icon: LucideIcon; title:string; target:Panel; subtitle?:string; value?:string};

function changes(previous:Draft, current:Draft, t:(key:string)=>string) {
  const items:Item[] = [];
  if (accessFields.some(field=>previous[field]!==current[field]))
    items.push({icon:CalendarDays,title:t("program"),target:"tickets",subtitle:accessSummary(current)+" · "+t("zone")});
  if (!sameEditorValues(previous.program,current.program) && current.program)
    items.push({icon:CalendarDays,title:t("program"),target:"date",subtitle:t(current.program.mode)});
  if (["title","description","category","vibe","bannerUrl"].some(key => previous[key as keyof Draft] !== current[key as keyof Draft]))
    items.push({icon:Pencil,title:t("details"),target:"details",subtitle:previous.title !== current.title ? previous.title+" → "+current.title : t("basics")});
  if (["startTime","endTime","city","locationName","latitude","longitude","googlePlaceId"].some(key => previous[key as keyof Draft] !== current[key as keyof Draft]))
    items.push({icon:CalendarDays,title:t("date"),target:"date",subtitle:[current.startTime.replace("T"," "),current.locationName].join(" · ")});
  if (!sameEditorValues(previous.lineup, current.lineup)) items.push({icon:MicVocal,title:t("lineup"),target:"lineup",subtitle:current.lineup.map(item => item.name).join(", ")});
  if (previous.ticketingMode !== current.ticketingMode || previous.externalTicketUrl !== current.externalTicketUrl)
    items.push({icon:Tickets,title:t("ticketsAccess"),target:"tickets",subtitle:current.externalTicketUrl || t("internal")});
  if (previous.organizerAbsorbsServiceFee !== current.organizerAbsorbsServiceFee || previous.vatPercentage !== current.vatPercentage)
    items.push({icon:Tickets,title:t("fees"),target:"tickets",value:current.vatPercentage != null ? current.vatPercentage + "%" : "—"});
  for (const ticket of current.ticketTypes) {
    const old = ticket.id && previous.ticketTypes.find(item => ticket.id === item.id);
    if (!old || !sameEditorValues(old, ticket)) {
      const differences = [];
      if (!sameEditorValues(old && old.groupOffer,ticket.groupOffer)) differences.push(t("groupOffer"));
      if (!sameEditorValues(old && old.accessPolicy,ticket.accessPolicy) || ticket.accessCode) differences.push(t(ticket.accessPolicy?"protectedSale":"publicSale"));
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

export function EditorChanges({event, initial, values, busy, go}: Pick<EditorProps, "values" | "busy" | "go"> & {
  event:Event; initial:Draft;
}) {
  const { t } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const { sold } = studioEventMetrics(event);
  const items = changes(initial, values, t);
  return <>
    <h2>{t("changes")}</h2>
    {scheduleChanged(initial,values) && <>
      <p>{t("accessImpact")}</p>
      {!!event.preparedPackCount && <p role="alert">{t("packImpact",{total:event.preparedPackCount})}</p>}
    </>}
    <div className={s.changeList}>
      {items.map(({ target, title, icon: Icon, subtitle, value }, i) => (
        <button key={target + i} type="button" disabled={busy} onClick={() => go(target)}
          data-testid={"studio-edit-" + target}>
          <Icon size={22} strokeWidth={1.8} aria-hidden />
          <span>
            <strong>{title}</strong>
            {subtitle && <span>{subtitle}</span>}
            {value && <span>{value}</span>}
          </span>
          <ChevronRight size={17} aria-hidden />
        </button>
      ))}
    </div>
    {sold != null && sold > 0 ? <div className={s.ticketNotice}>
      <ShieldCheck size={20}/><div>{t("sold",{count:sold})}<p>{t("preserved")}</p></div>
    </div> : <p>{t("linked")}</p>}
  </>;
}

export function LockedEditor({event, busy, leave}: Pick<EditorProps, "busy" | "leave"> & {event:Event}) {
  const { t,i18n } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const { t: copy } = useTranslation("studio");
  const stats = studioEventMetrics(event);
  const state = dashboardEventCapabilities(event, Date.now());
  const pending = state.cancellationPending || state.cancelled;
  const desktop = useStudioDesktop();
  const back = () => leave();
  const n = (value?:number) => numberText(value,i18n.language);
  const extra = <div className={tool.summary}>
    {!event.externalTicketUrl && <>
      <div>
        <p>{copy("sold")}<strong>{n(stats.sold)}{stats.capacity != null && " / "+n(stats.capacity)}</strong></p>
        <p>{copy("revenue")}<strong>{n(stats.revenue)}{stats.revenue != null && " RON"}</strong></p>
        <p>{copy("checked")}<strong>{n(stats.scanned)}</strong></p>
      </div>
      {!!stats.capacity && stats.sold != null && <progress aria-label={copy("sold")} value={stats.sold} max={stats.capacity}/>}
    </>}
  </div>;
  const action = pending ?
    <button className={s.secondary} type="button" onClick={()=>leave(adminLink(event.id)+"&view=cancellation")}><FileText size={18}/>{t("request")}</button> :
    !desktop && <button className={s.secondary} type="button" onClick={back}><ChevronLeft size={18}/>{t("back")}</button>;
  return <EventTool event={event} id="editor" wideEditor={desktop} title={t("blocked")} busy={busy} extra={extra} exit={back} footer={action}>
    <div className={s.locked} data-testid="studio-editor-locked"><LockKeyhole/><strong>{t("paused")}</strong><p>{t(pending ? "locked" : "finished")}</p></div>
  </EventTool>;
}
