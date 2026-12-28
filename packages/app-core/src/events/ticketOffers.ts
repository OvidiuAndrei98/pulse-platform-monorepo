import type { components } from "@packages/api-client/schema";
import { groupPriceRon } from "../checkout/offers";
import { venueTime, wallTime } from "./dateTimeValues";

type Schema=components["schemas"];
type Policy=Schema["TicketAccessPolicy"];
type Group=Schema["TicketGroupOffer"];
export type TicketOptions=Schema["TicketOfferInput"];
export type OfferTier=TicketOptions & {
  id?:string; priceRon:number; capacity:number; startSales:string; endSales:string; ticketsSold?:number;
};

/** Template periods are empty until this edition's own sales dates are set. */
export function editableOffers(ticket:TicketOptions,template=false,format:(value:string)=>string=wallTime):TicketOptions {
  const dates=<T extends Policy>(p:T) => ({...p,startsAt:template?"":format(p.startsAt),endsAt:template?"":format(p.endsAt)});
  return {
    ...(ticket.groupOffer && {groupOffer:dates(ticket.groupOffer)}),
    ...(ticket.accessPolicy && {accessPolicy:dates(ticket.accessPolicy)}),
    ...(!template && ticket.clearGroupOffer && {clearGroupOffer:true}),
    ...(!template && ticket.clearAccessPolicy && {clearAccessPolicy:true}),
  };
}
export function newGroup(ticket:OfferTier):Group {
  return {size:4,discountPercent:20,startsAt:ticket.startSales,endsAt:ticket.endSales,
    perOrder:1,limit:Math.max(1,Math.floor(ticket.capacity/4)),individualSales:true};
}
export function newAccessPolicy(ticket:OfferTier):Policy {
  return {startsAt:ticket.startSales,endsAt:ticket.endSales,perOrder:Math.min(8,ticket.capacity),limit:ticket.capacity};
}

export function offerControls(ticket:OfferTier,update:(value:TicketOptions)=>void) {
  const {groupOffer:g,accessPolicy:p}=ticket;
  const group=(value:Partial<Group>)=>g && update({groupOffer:{...g,...value}});
  const policy=(value:Partial<Policy>)=>p && update({accessPolicy:{...p,...value}});
  return {
    group,policy,
    toggleGroup(enabled:boolean) {
      if (enabled!==!!g) update({groupOffer:enabled?newGroup(ticket):undefined,clearGroupOffer:!enabled && !!ticket.id || undefined});
    },
    togglePolicy(enabled:boolean) {
      if (enabled!==!!p) update({accessPolicy:enabled?newAccessPolicy(ticket):undefined,accessCode:undefined,
        clearAccessPolicy:!enabled && !!ticket.id || undefined});
    },
    fixedPrice(enabled:boolean) {
      if (g && enabled!==(g.totalPriceRon!=null)) group(enabled
        ? {totalPriceRon:groupPriceRon(ticket),discountPercent:undefined}
        : {totalPriceRon:undefined,discountPercent:20});
    },
  };
}
export function offerSummary(ticket:OfferTier,language:string) {
  const ro=language.startsWith("ro");
  const g=ticket.groupOffer;
  const left=Math.max(0,Math.min(ticket.capacity,ticket.accessPolicy?.limit??ticket.capacity)-(ticket.ticketsSold??0));
  const period=[ticket.startSales,ticket.endSales].map(date=>date?.replace("T"," ")).filter(Boolean).join(" – ");
  return [left+(ro?" disponibile":" available"),period,g && (ro?"Grup de ":"Group of ")+g.size,
    ticket.accessPolicy && (ro?"Cu cod":"Access code")].filter(Boolean).join(" · ");
}

export function offerPreview(ticket:OfferTier,language:string) {
  const g=ticket.groupOffer;
  if (!g || g.size<2 || g.size>8) return "";
  const price=groupPriceRon(ticket);
  if (!Number.isFinite(price) || price<=0) return "";
  const ro=language.startsWith("ro");
  const money=(n:number)=>n.toLocaleString(ro?"ro-RO":"en-GB",{maximumFractionDigits:2})+(ro?" lei":" RON");
  const saving=ticket.priceRon*g.size-price;
  return [money(price)+(ro?" / grup":" / group"),money(price/g.size)+(ro?" / persoană":" / person"),
    saving>0 && (ro?"Economie ":"Save ")+money(saving),g.size+(ro?" locuri din stoc":" inventory units")].filter(Boolean).join(" · ");
}

export function resolveOffers(ticket:OfferTier,original?:TicketOptions) {
  const result:TicketOptions={};
  const errors:Partial<Record<"accessCode"|"groupOffer"|"accessPolicy",string>>={};
  const invalid="studioFlow.editor.invalidOffer";
  const validNumber=(n:number)=>Number.isInteger(n) && n>0 && n<=2147483647;
  const resolve=<T extends Policy>(p:T,key:"groupOffer"|"accessPolicy")=>{
    const startsAt=venueTime(p.startsAt||ticket.startSales,original?.[key]?.startsAt);
    const endsAt=venueTime(p.endsAt||ticket.endSales,original?.[key]?.endsAt);
    if (!startsAt || !endsAt) errors[key]="studioFlow.editor.dst";
    else if (!validNumber(p.limit)||!validNumber(p.perOrder)||p.perOrder>p.limit||
        Date.parse(startsAt)>=Date.parse(endsAt)||Date.parse(startsAt)<Date.parse(venueTime(ticket.startSales))||
        Date.parse(endsAt)>Date.parse(venueTime(ticket.endSales))) errors[key]=invalid;
    return {...p,startsAt,endsAt};
  };
  if(ticket.groupOffer){
    const g=resolve(ticket.groupOffer,"groupOffer");
    result.groupOffer=g;
    if (!validNumber(g.size)||g.size<2||g.size>8||g.size>ticket.capacity||g.size*g.perOrder>8||
      !ticket.priceRon || (g.totalPriceRon!=null)===(g.discountPercent!=null) ||
      (g.totalPriceRon!=null&&!validNumber(g.totalPriceRon)) ||
      (g.discountPercent!=null&&(!validNumber(g.discountPercent)||g.discountPercent>=100)) ||
      groupPriceRon(ticket)<1 || groupPriceRon(ticket)>ticket.priceRon*g.size) errors.groupOffer=invalid;
  } else if(ticket.clearGroupOffer && original?.groupOffer) result.clearGroupOffer=true;
  if(ticket.accessPolicy){
    const p=resolve(ticket.accessPolicy,"accessPolicy");
    result.accessPolicy=p;
    if(p.perOrder>8 || p.limit<(ticket.ticketsSold??0) || result.groupOffer && (result.groupOffer.size>p.perOrder ||
      Date.parse(p.startsAt)>=Date.parse(result.groupOffer.endsAt) || Date.parse(p.endsAt)<=Date.parse(result.groupOffer.startsAt))) errors.accessPolicy=invalid;
    const code=ticket.accessCode?.trim();
    if (code) result.accessCode=code;
    if ((!original?.accessPolicy && !code) || (code && ([...code].length<6 || code.length>96))) errors.accessCode="studioFlow.editor.invalidCode";
  } else if(ticket.clearAccessPolicy && original?.accessPolicy) result.clearAccessPolicy=true;
  return {result,errors};
}

/** Local drafts must never retain a purchase secret. */
export function redactOfferCode(key:string,value:unknown) {
  return key==="accessCode" ? undefined : value;
}
