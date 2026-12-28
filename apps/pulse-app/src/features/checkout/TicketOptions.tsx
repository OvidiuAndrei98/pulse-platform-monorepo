"use client";

import {useTranslation} from "react-i18next";
import {TicketQuantityStepper} from "@/components/ui/TicketQuantityStepper";
import type {TicketTier} from "@/core/DataProvider";
import {formatRon} from "@packages/app-core/events/serviceFee";
import {changeGroups, groupKey, groupLimit, groupPriceRon, individualCount} from "@packages/app-core/checkout/offers";
import {changeTicketQuantity, ticketQuantityLimit} from "@packages/app-core/checkout/ticketAvailability";

type Selection=Record<string,number>;
type Props={
  ticket: TicketTier;
  tickets: readonly TicketTier[];
  quantities: Selection;
  onChange:(update:(current:Selection)=>Selection)=>void;
  disabled?:boolean;
  nowMs:number|null;
  prefix:"event"|"checkout"|"outing";
  recipients?:number;
};

export function TicketOptions({ticket,tickets,quantities,onChange,disabled,nowMs,prefix,recipients}:Props) {
  const {t,i18n}=useTranslation(),ro=i18n.language.startsWith("ro");
  const {id,groupOffer:offer}=ticket;
  const count=quantities[groupKey(id)]??0;
  const seats=count*(offer?.size??0);
  const individual=individualCount(ticket,quantities);
  const maximum=ticketQuantityLimit(tickets,quantities,id,nowMs)-seats;
  const groupPrice=groupPriceRon(ticket);
  const savings=(offer?.size??0)*ticket.priceRon-groupPrice;
  const price=(n:number)=>ro?formatRon(n).replace("RON","lei"):formatRon(n);
  const groupName=(ro?"Grup de ":"Group of ")+offer?.size;
  const groupMax=recipients===undefined?groupLimit(tickets,quantities,id,nowMs):
    Math.min(groupLimit(tickets,{},id,nowMs),Math.floor(recipients/(offer?.size??1)));
  const groupStatus=offer&&nowMs!==null ? Date.parse(offer.startsAt)>nowMs?t("checkout.salesNotStarted")
    : Date.parse(offer.endsAt)<=nowMs?t("checkout.salesEnded")
    : !groupMax && !groupLimit([ticket],{},id,nowMs)?t("checkout.soldOut"):null : null;
  return <>
    {recipients===undefined&&offer?.individualSales!==false&&<div className="flex flex-wrap items-center justify-end gap-2">
      {(offer||prefix==="checkout")&&<span className="mr-auto text-sm text-foreground/75">{offer?(ro?"Individual":"Single tickets"):t("checkout.quantity")}</span>}
      <TicketQuantityStepper name={ticket.name} value={individual} maximum={maximum} disabled={disabled}
        testIDPrefix={prefix+"-ticket-"+id}
        onStep={delta=>onChange(current=>changeTicketQuantity(tickets,current,id,(current[id]??0)+delta,nowMs))}/>
    </div>}
    {offer&&<div className="space-y-2 border-t border-white/10 pt-3" data-testid={prefix+"-group-"+id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 text-sm font-semibold">
        <h4>{groupName}</h4>
        <span className="text-primary">{price(groupPrice)} / {ro?"grup":"group"}</span>
      </div>
      <p className="text-xs leading-5 text-foreground/75">
        {price(groupPrice/offer.size)} / {ro?"persoană":"person"}
        {savings>0&&<span className="text-emerald-300"> · {ro?"Economisești ":"Save "}{price(savings)}</span>}
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span aria-live="polite" className="mr-auto max-w-36 text-xs leading-5 text-foreground/80">
          {count>0?count+(ro?(count===1?" pachet":" pachete"):(count===1?" pack":" packs"))+" · "+seats+(ro?" bilete":" tickets"):groupStatus}
        </span>
        <TicketQuantityStepper name={ticket.name+" · "+groupName} value={count} maximum={groupMax}
          disabled={disabled || !!groupStatus} testIDPrefix={prefix+"-group-"+id}
          onStep={delta=>onChange(current=>{
            const groups=(current[groupKey(id)]??0)+delta;
            if(recipients===undefined) return changeGroups(tickets,current,id,groups,nowMs);
            return groups<0||groups>groupMax?current:{[id]:recipients,...(groups>0&&{[groupKey(id)]:groups})};
          })}/>
      </div>
      {recipients!==undefined && !offer.individualSales && seats!==recipients && <p className="text-xs text-amber-200">
        {ro?"Selectează câte un pachet pentru fiecare grup de ":"Choose one pack for every group of "}{offer.size}{ro?" persoane.":" recipients."}
      </p>}
    </div>}
  </>;
}

export function GroupPromoNotice(){
  const {i18n}=useTranslation();
  return <p className="text-sm leading-5 text-foreground/75">{i18n.language.startsWith("ro")
    ?"Prețul de grup este deja aplicat. Nu poți adăuga un cod promoțional la această comandă."
    :"Group pricing is already included. Promo codes cannot be added to this order."}</p>;
}
