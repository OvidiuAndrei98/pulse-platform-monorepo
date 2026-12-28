import { isEventId, normalizeEvent, type Event, type Ticket } from "../data/events";

export type Grant = Readonly<{
  ticket: Ticket;
  token: string;
  owner: string|null;
  eventId: string;
  expires: number;
}>;

export function parseUnlock(event:Event, response:unknown, owner:string|null, now=Date.now()):Grant | undefined {
  if (!event.hasLockedTickets || !response || typeof response!=="object") return;
  const {ticket,unlockToken,expiresAt}=response as Record<string,unknown>;
  if (typeof unlockToken!=="string" || !unlockToken.trim() || typeof expiresAt!=="string" || !(Date.parse(expiresAt)>now)) return;
  const tier=normalizeEvent({...event,ticketTypes:[ticket]})?.ticketTypes[0];
  if (!tier?.accessPolicy || !isEventId(tier.id) || event.ticketTypes.some(t=>t.id===tier.id)) return;
  const expires=Math.min(Date.parse(expiresAt),Date.parse(tier.accessPolicy.endsAt));
  if (expires<=now) return;
  return {ticket:tier,token:unlockToken,owner,eventId:event.id,expires};
}

export function grantFor(grants:readonly Grant[],eventId:string,id:string,owner:string|null,now=Date.now()) {
  return grants.find(row=>row.eventId===eventId && row.owner===owner && row.expires>now && row.ticket.id===id)?.token;
}

export function withUnlocks<T extends Event|undefined>(event:T, grants:readonly Grant[],owner:string|null,now=Date.now()):T {
  if (!event?.hasLockedTickets) return event;
  const unlocked=grants.filter(row=>row.eventId===event.id && row.owner===owner && row.expires>now &&
    !event.ticketTypes.some(t=>t.id===row.ticket.id));
  if (!unlocked.length) return event;
  return {...event,ticketTypes:[...event.ticketTypes,...unlocked.map(row=>row.ticket)]};
}

// A navigation param is serializable and can be copied to browser history.
// Pass only a random local reference. Clear the handoff after the destination
// mounts, or promptly if the transition is interrupted.
let handoff: {id:string;grants:readonly Grant[];timer:ReturnType<typeof setTimeout>} | undefined;
export function beginHandoff(id:string,grants:readonly Grant[]) {
  clearTimeout(handoff?.timer);
  handoff={id,grants,timer:setTimeout(()=>clearHandoff(id),30_000)};
}
export function readHandoff(id?:string) {
  return id && handoff?.id===id ? handoff.grants : [];
}
export function clearHandoff(id?:string) {
  if (!id || handoff?.id!==id) return;
  clearTimeout(handoff.timer);
  handoff=undefined;
}
