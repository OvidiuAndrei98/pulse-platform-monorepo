"use client";

import { useTranslation } from "react-i18next";
import { offerControls, offerPreview, type OfferTier, type TicketOptions } from "@packages/app-core/events/ticketOffers";
import { StudioWhen } from "./StudioWhen";
import s from "./editor.module.css";

type Issues = Partial<Record<"accessCode"|"groupOffer"|"accessPolicy",string>>;

export function TierOffers({ticket, update, errors}:{
  ticket:OfferTier; update(value:TicketOptions):void; errors:Issues;
}) {
  const {t,i18n}=useTranslation(undefined,{keyPrefix:"studioFlow.editor"});
  const {groupOffer:g,accessPolicy:p}=ticket;
  const {toggleGroup,togglePolicy,group,policy,fixedPrice}=offerControls(ticket,update);
  const number=(label:string,value:number,set:(n:number)=>void)=>
    <label>{label}<input type="number" inputMode="numeric" step={1} min={1} value={value || ""}
      onChange={event=>set(Number(event.target.value))}/></label>;
  const period=(id:string,options:NonNullable<typeof p>,change:typeof policy)=>
    (["startsAt","endsAt"] as const).map(field=><StudioWhen key={field} id={id+"-"+field}
      value={options[field] || (field==="startsAt"?ticket.startSales:ticket.endSales)}
      label={t(field==="startsAt"?"starts":"ends")} onChange={value=>change({[field]:value})}/>);
  const tabs=(first:string,second:string,active:boolean,choose:(enabled:boolean)=>void)=>
    <div className={s.switch}>
      <button type="button" aria-pressed={!active} onClick={()=>choose(false)}>{first}</button>
      <button type="button" aria-pressed={active} onClick={()=>choose(true)}>{second}</button>
    </div>;

  return <>
    {(!!g || ticket.priceRon>0) && <label className={s.card}>
      <input type="checkbox" checked={!!g} data-testid="studio-group-offer"
        onChange={event=>toggleGroup(event.target.checked)}/>{t("groupOffer")}
    </label>}
    {g && <>
      {tabs(t("percent"),t("fixedPrice"),g.totalPriceRon!=null,fixedPrice)}
      <div className={s.columns}>
        {number(t("groupSize"),g.size,size=>group({size}))}
        {g.totalPriceRon!=null ? number(t("groupTotal"),g.totalPriceRon,totalPriceRon=>group({totalPriceRon}))
          : number(t("percent"),g.discountPercent ?? 0,discountPercent=>group({discountPercent}))}
      </div>
      <p aria-live="polite">{offerPreview(ticket,i18n.language)}</p>
      <div className={s.columns}>
        {number(t("groupLimit"),g.limit,limit=>group({limit}))}
        {number(t("groupsOrder"),g.perOrder,perOrder=>group({perOrder}))}
      </div>
      {period("group",g,group)}
      <label className={s.card}><input type="checkbox" checked={g.individualSales}
        onChange={event=>group({individualSales:event.target.checked})}/>{t("separate")}</label>
      <p>{t("groupNoPromo")}</p>
      {errors.groupOffer && <p role="alert">{errors.groupOffer}</p>}
    </>}
    <h2>{t("visibility")}</h2>
    {tabs(t("publicSale"),t("protectedSale"),!!p,togglePolicy)}
    {p && <>
      <label>{t("code")}<input type="password" autoComplete="new-password" spellCheck={false} autoCapitalize="none"
        value={ticket.accessCode ?? ""} maxLength={96} onChange={event=>update({accessCode:event.target.value})}/>
        {errors.accessCode && <small role="alert">{errors.accessCode}</small>}</label>
      <p>{t("codeHint")}</p>
      <div className={s.columns}>
        {number(t("codeLimit"),p.limit,limit=>policy({limit}))}
        {number(t("codeOrder"),p.perOrder,perOrder=>policy({perOrder}))}
      </div>
      <p>{t("codeUnits")}</p>
      {period("access",p,policy)}
      {errors.accessPolicy && <p role="alert">{errors.accessPolicy}</p>}
    </>}
  </>;
}
