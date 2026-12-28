import type { ReadableSchema } from "@packages/api-client/schema-types";

type Selection = Record<string,number>;
export type TicketOffer = Pick<ReadableSchema<"TicketTypeResponse">, "groupOffer"|"accessPolicy"|"groupCount">;
type Tier = TicketOffer & { id:string };
type Priced = Tier & { priceRon:number };
type Stock = Tier & { capacity:number; ticketsSold?:number; startSales:string; endSales:string };

// Each base tier keeps the total number of people. The additional selection
// key records how many groups are included, and is never sent as a tier ID.
export const groupKey = (id:string) => "group:"+id;
export const hasGroups = (selection:Selection) => Object.entries(selection).some(([key,n])=>key.startsWith("group:") && n>0);

export function individualCount(ticket:Tier, selection:Selection) {
  return (selection[ticket.id]??0) - (ticket.groupOffer?.size??0)*(selection[groupKey(ticket.id)]??0);
}
export function groupPriceRon(ticket:Pick<Priced,"groupOffer"|"priceRon">) {
  const g=ticket.groupOffer;
  if (!g) return 0;
  return g.totalPriceRon ?? Math.floor((g.size*ticket.priceRon*(100-(g.discountPercent??0))+50)/100);
}
export function linePriceRon(ticket:Priced, selection:Selection) {
  return individualCount(ticket,selection)*ticket.priceRon + (selection[groupKey(ticket.id)]??0)*groupPriceRon(ticket);
}
export function checkoutItem(ticket:Tier, selection:Selection, unlockToken?:string) {
  const groups=selection[groupKey(ticket.id)]??0;
  return {ticketTypeId:ticket.id,quantity:selection[ticket.id]??0,...(groups>0 && {groupCount:groups}),...(unlockToken && {unlockToken})};
}

export function groupLimit(tickets:readonly Stock[],selection:Selection,id:string,nowMs:number|null=Date.now()) {
  const ticket=tickets.find(t=>t.id===id),group=ticket?.groupOffer;
  if (!ticket || !group || nowMs==null || !Number.isInteger(group.size) || group.size<2 || group.size>8) return 0;
  if (!(Date.parse(ticket.startSales)<=nowMs && Date.parse(ticket.endSales)>nowMs &&
      Date.parse(group.startsAt)<=nowMs && Date.parse(group.endsAt)>nowMs)) return 0;
  const locked=ticket.accessPolicy;
  if (locked && !(Date.parse(locked.startsAt)<=nowMs && Date.parse(locked.endsAt)>nowMs)) return 0;
  const others=tickets.reduce((total,t)=>total+(id===t.id ? 0 : (selection[t.id]??0)),0);
  const available=Math.min(8,16-others,locked?.perOrder??8,Math.min(ticket.capacity,locked?.limit??ticket.capacity)-(ticket.ticketsSold??0));
  const seats=available-individualCount(ticket,selection);
  return Math.max(0,Math.min(group.limit-(ticket.groupCount??0),group.perOrder,Math.floor(seats/group.size)));
}

export function changeGroups(tickets:readonly (Stock & {priceRon:number})[],selection:Selection,id:string,nextGroupCount:number,nowMs:number|null=Date.now()) {
  const ticket=tickets.find(t=>t.id===id);
  if (!ticket?.groupOffer || !Number.isSafeInteger(nextGroupCount) || nextGroupCount<0 || nextGroupCount>groupLimit(tickets,selection,id,nowMs)) return selection;
  const next={...selection};
  const count=individualCount(ticket,selection)+nextGroupCount*ticket.groupOffer.size;
  if (nextGroupCount) {
    next[groupKey(id)]=nextGroupCount;
    for (const tier of tickets) if (tier.priceRon===0) delete next[tier.id];
  } else delete next[groupKey(id)];
  if (count) next[id]=count; else delete next[id];
  return next;
}

export function validOfferCounts(tickets:readonly Stock[],selection:Selection,now?:number) {
  for (const [key,n] of Object.entries(selection)) {
    if (!key.startsWith("group:")) continue;
    const id=key.slice(6),ticket=tickets.find(t=>t.id===id);
    if (!ticket?.groupOffer || !Number.isSafeInteger(n) || n<1 || individualCount(ticket,selection)<0 ||
      (now!=null && n>groupLimit(tickets,selection,id,now))) return false;
  }
  return tickets.every(ticket=>{
    const n=selection[ticket.id]??0;
    return n===0 || (n<=(ticket.accessPolicy?.perOrder??8) &&
      (ticket.groupOffer?.individualSales!==false || individualCount(ticket,selection)===0));
  });
}
