"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgePercent, ChevronRight, ExternalLink, Plus, Ticket, Trash2 } from "lucide-react";
import type { UseFormReturn } from "react-hook-form";
import { canRemoveTicket, stockFloor } from "@packages/app-core/events/ticketInventory";
import { offerSummary } from "@packages/app-core/events/ticketOffers";
import { TierOffers } from "./StudioTierOffers";
import { sessionLabels, toggleSession } from "@packages/app-core/events/program";
import { accessFields, accessPicker, accessValue } from "@packages/app-core/events/accessSchedule";
import { StepperInput } from "@/features/events/form/FormField";
import { useStudio } from "./StudioWorkspace";
import { StudioWhen } from "./StudioWhen";
import type { Draft } from "./editorData";
import s from "./editor.module.css";

export function EditorTickets({form, values, active, open, legacy}: {
  form:UseFormReturn<Draft>; values:Draft; active?:number|"fees"; open(index?:number|"fees"):void; legacy:boolean;
}) {
  const { t } = useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const { t: copy, i18n } = useTranslation();
  const { user } = useStudio();
  const [canSell, permit] = useState(false);
  const {errors} = form.formState;
  const {ticketTypes:types,ticketingMode:mode} = values;
  const change = {shouldDirty:true};
  const removed = values.removedTicketTypeIds ?? [];
  const locked = types.some(item => item.id) || removed.length > 0;
  useEffect(() => {
    let current = true;
    void user.getOrganizerProfile().then(profile => {
      if (current) permit(!!profile?.stripeChargesEnabled && !!profile?.stripePayoutsEnabled);
    }).catch(() => { if (current) permit(false); });
    return () => { current = false; };
  },[user]);
  function addTicket() {
    form.setValue("ticketTypes",[...types,{name:"",priceRon:0,capacity:50,startSales:"",endSales:"",description:""}],change);
    open(types.length);
  }
  function removeTicket(index:number) {
    const ticket = types[index];
    if (!ticket || !canRemoveTicket(ticket,values.ticketTypesRevision)) return;
    if (ticket.id) form.setValue("removedTicketTypeIds",[...removed,ticket.id],change);
    form.setValue("ticketTypes",types.filter((_,i) => i !== index),change);
    open();
  }
  if (active === "fees") return <>
    <h2>{copy("ticketForm.vatLabel")}</h2>
    {([21,11,0] as const).map(value => <label key={value} className={s.card}>
      <input type="radio" name="vat" value={value} checked={values.vatPercentage === value}
        onChange={()=>form.setValue("vatPercentage",value,change)}/>
      {copy(value === 21 ? "ticketForm.vatStandard" : value === 11 ? "ticketForm.vatReduced" : "ticketForm.noVat")}
    </label>)}
    <p>{copy("ticketForm.vatHint")}</p>
    {types.some(item => item.priceRon > 0) && <>
      <label className={s.card}><input type="checkbox" {...form.register("organizerAbsorbsServiceFee")}/>{copy("ticketForm.absorbFee")}</label>
      <p>{copy("ticketForm.absorbFeeHint")}</p>
    </>}
    {errors.vatPercentage && <p role="alert">{errors.vatPercentage.message}</p>}
  </>;
  if (active != null && types[active]) {
    const ticket = types[active];
    const fields = errors.ticketTypes?.[active];
    const paid = ticket.priceRon > 0;
    return <>
      <label>{t("tierName")}<input {...form.register(`ticketTypes.${active}.name`)}/><small role="alert">{fields?.name?.message}</small></label>
      <div className={s.switch}>
        <button type="button" disabled={!canSell} aria-pressed={paid} onClick={()=>form.setValue(`ticketTypes.${active}.priceRon`,ticket.priceRon || 10,change)}>{t("paid")}</button>
        <button type="button" aria-pressed={!paid} onClick={()=>form.setValue(`ticketTypes.${active}.priceRon`,0,change)}>{t("free")}</button>
      </div>
      {!canSell && <p>{copy("ticketForm.stripeRequired")}</p>}
      <div className={s.columns}>
        <label>{t("price")}<input type="number" min={0} step={1} disabled={!paid || !canSell}
          {...form.register(`ticketTypes.${active}.priceRon`,{valueAsNumber:true})}/><small role="alert">{fields?.priceRon?.message}</small></label>
        <div>{t("qty")}<StepperInput value={ticket.capacity} label={t("qty")} min={stockFloor(ticket)}
          onChange={capacity=>form.setValue(`ticketTypes.${active}.capacity`,capacity,change)}/><small role="alert">{fields?.capacity?.message}</small></div>
      </div>
      {!!ticket.ticketsSold && <p>{copy("ticketForm.occupied",{count:ticket.ticketsSold})}</p>}
      {!!values.program?.sessions.length && <>
        <h2>{t("chooseSessions")}</h2><p>{t("oneEntry")}</p>
        {values.program.sessions.map((session,i)=>{
          const {title,hours,cutoff} = sessionLabels(session,i18n.language);
          return <label className={s.card} key={session.id}>
          <input type="checkbox" checked={!!ticket.sessionIds?.includes(session.id)} disabled={!!ticket.ticketsSold}
            data-testid={"studio-tier-session-"+i} onChange={()=>{
              form.setValue(`ticketTypes.${active}.sessionIds`,toggleSession(ticket,session.id),change);
              form.clearErrors(`ticketTypes.${active}.sessionIds`);
            }}/>
          <span>{title}<small>{hours}{session.cancelled ? " · "+t("cancelSession") : cutoff && " · "+t("lastEntry")+" "+cutoff}</small></span>
        </label>;})}
        {fields?.sessionIds?.message && <p role="alert">{fields.sessionIds.message}</p>}
      </>}
      <h2>{t("sales")}</h2>
      {(["startSales","endSales"] as const).map(key => <StudioWhen id={key} key={key} value={ticket[key]}
        label={t(key === "startSales" ? "starts" : "ends")} error={fields?.[key]?.message}
        onChange={value=>{
          form.setValue(`ticketTypes.${active}.${key}`,value,change);
          form.clearErrors(`ticketTypes.${active}.${key}`);
        }}/>)}
      <TierOffers ticket={ticket}
        errors={{accessCode:fields?.accessCode?.message,groupOffer:fields?.groupOffer?.message,accessPolicy:fields?.accessPolicy?.message}}
        update={patch=>{
          form.setValue(`ticketTypes.${active}`,{...ticket,...patch},change);
          form.clearErrors([`ticketTypes.${active}.groupOffer`,`ticketTypes.${active}.accessCode`,`ticketTypes.${active}.accessPolicy`]);
        }}/>
      <label>{t("optional")}<input maxLength={1000} {...form.register(`ticketTypes.${active}.description`)}/></label>
      {canRemoveTicket(ticket,values.ticketTypesRevision) && <button className={s.text} type="button" onClick={()=>removeTicket(active)}><Trash2 size={16}/>{copy("ticketForm.deleteType")}</button>}
    </>;
  }
  const total = types.reduce((sum,item) => sum + item.capacity,0);
  let link:URL|undefined;
  try {
    const url = new URL(values.externalTicketUrl);
    if (url.protocol === "https:" && !url.username && !url.password) link = url;
  } catch { /* The address is incomplete. */ }
  return <>
    <h2>{t("program")}<small>{t("zone")}</small></h2>
    {legacy && values.accessStartsAt == null && values.accessEndsAt == null ? <>
      <p>{t("legacyAccess")}</p>
      <button type="button" className={s.secondary} onClick={()=>{
        form.setValue("accessStartsAt",values.startTime,change);
        form.setValue("accessEndsAt",values.endTime,change);
      }}>{t("setAccess")}</button>
    </> : <>
      {accessFields.map(key => {
        const label = t(key === "accessStartsAt" ? "doors" : "lastEntry");
        const value = accessValue(values,key);
        const {local, choices, skipped} = accessPicker(value);
        const set = (next:string) => {form.setValue(key,next,change);form.clearErrors(key);};
        return <div key={key}>
          <StudioWhen id={key} label={label} value={local} onChange={set}
            error={skipped ? t("skipped") : errors[key]?.message}/>
          {!!choices.length && <div className={s.switch}>
            {choices.map(({instant,label})=><button type="button" key={instant} aria-pressed={value===instant}
              onClick={()=>set(instant)}>{label}</button>)}
          </div>}
        </div>;
      })}
      {!!values.program?.sessions.length && <p>{t("sessionLimits")}</p>}
      {legacy && <button type="button" className={s.secondary} onClick={()=>{
        form.setValue("accessStartsAt",undefined,change);
        form.setValue("accessEndsAt",undefined,change);
        form.clearErrors(["accessStartsAt","accessEndsAt"]);
      }}>{t("accessReset")}</button>}
    </>}
    <h2>{t("access")}</h2>
    <div className={s.switch}>
      <button type="button" aria-pressed={mode === "spottr"} onClick={()=>form.setValue("ticketingMode","spottr",change)}>{t("internal")}</button>
      <button type="button" aria-pressed={mode === "external"} data-testid="studio-external" disabled={locked}
        onClick={()=>form.setValue("ticketingMode","external",change)}>{t("external")}</button>
    </div>
    {mode === "external" ? <>
      <label>{copy("ticketForm.externalUrl")}<input type="url" maxLength={2048} placeholder="https://…" {...form.register("externalTicketUrl")}/>
        <small role="alert">{errors.externalTicketUrl?.message}</small></label>
      <p>{t("externalHint")}</p>
      {link && <section className={s.outbound}>
        {values.bannerUrl && <img src={values.bannerUrl} alt=""/>}<h2>{values.title}</h2>
        <a target="_blank" rel="noopener noreferrer" href={link.href} className={s.secondary}><ExternalLink size={16}/>{t("get")}</a>
      </section>}
    </> : <>
      <h2>{copy("ticketForm.title")}<small>{t("count",{count:total})}</small></h2>
      {types.map((item,index)=><button type="button" key={item.id ?? index} className={s.card}
        data-testid={"studio-tier-"+index} onClick={()=>open(index)} aria-invalid={!!errors.ticketTypes?.[index]}>
        <Ticket size={20}/><span>{item.name || t("tier")}<small>{offerSummary(item,i18n.language)}</small></span>
        {item.priceRon ? item.priceRon+" RON" : t("free")}<ChevronRight size={16}/>
      </button>)}
      <button type="button" className={s.secondary} onClick={addTicket} data-testid="studio-new-tier"><Plus size={18}/>{copy("ticketForm.addType")}</button>
      {locked && <p>{copy("ticketForm.externalLocked")}</p>}
      <button type="button" className={s.card} data-testid="studio-fees" aria-invalid={!!errors.vatPercentage} onClick={()=>open("fees")}>
        <BadgePercent/><span>{t("fees")}<small>{values.vatPercentage != null ? t("vat")+" · "+values.vatPercentage+"%" : t("confirmTax")}</small></span><ChevronRight size={16}/>
      </button>
      <p role={errors.vatPercentage ? "alert" : undefined}>{errors.vatPercentage?.message ?? t("confirmTax")}</p>
    </>}
  </>;
}
