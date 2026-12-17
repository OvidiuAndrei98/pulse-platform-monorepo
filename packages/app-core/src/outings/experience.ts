import {admissionOpen,exactDestination} from './timeline';
import {planningToday,type OutingPlan} from './model';
import type {components} from '@packages/api-client/schema';
import { getTicketAvailability, getRemainingTicketCapacity, groupTicketOfferReason } from '../checkout/ticketAvailability';
import { checkoutTotals } from '../checkout/totals';
import type { EventCommission } from '../events/serviceFee';

export function planNextAction(plan:OutingPlan,actor?:string) {
 if(plan.status==='pending')return 'invited';
 if(plan.chosenEventId)return 'confirmed';
 const owner=plan.ownerId===actor;
 if(plan.outingDate)return owner?'chooseDestination':'yourPreference';
 const dates=plan.candidateDates??[];
 const answered=dates.length>0&&dates.every(day=>day.responses.some(r=>r.userId===actor));
 return owner?'chooseNight':answered?'waiting':'yourNights';
}
export function eligiblePlanRecipients(plan:OutingPlan) {
 // Keep ineligible members visible with their status. The selector below
 // decides separately which of them can receive a new ticket.
 return plan.members.filter(member=>member.status==='accepted');
}
export function recipientHasPendingAccess(member:OutingPlan['members'][number]) {
 return !!member.reserved||member.ticketState==='offered'||member.ticketState==='processing';
}
export function automaticPlanRecipients(plan:OutingPlan) {
 return eligiblePlanRecipients(plan).filter(member=>member.attendance==='yes'&&member.ticketState==='none'&&member.hasTicket===false&&!recipientHasPendingAccess(member));
}
type Recipient = OutingPlan['members'][number];
export type TicketCheckoutSelection=components['schemas']['OutingPurchase'];
export type RecipientPromo={code:string;discountPercent:number};

export function eligibleTicketTier(plan:OutingPlan|undefined, tier:{sessionIds?:readonly string[]}, now:number) {
 if (!plan) return true;
 const option=plan.options?.find(o=>o.eventId===plan.chosenEventId&&o.sessionId===plan.sessionId);
 if (!admissionOpen(plan,now)||plan.canBuy===false&&plan.canGift===false||plan.destinationInvalid || plan.lifecycle==='cancelled' || plan.lifecycle==='completed' || Date.parse(plan.expiresAt)<=now ||
     (option?.lastEntryAt && Date.parse(option.lastEntryAt)<=now) || (option?.endTime && Date.parse(option.endTime)<=now)) return false;
 return plan.sessionId ? !!tier.sessionIds?.includes(plan.sessionId) : !tier.sessionIds?.length;
}

export function giftWindowOpen(event:{startTime:string;giftPurchasesAvailable?:boolean;program?:{sessions:readonly {id:string;startTime:string;cancelled?:boolean}[]}},tier:{sessionIds?:readonly string[]}|undefined,plan:OutingPlan|undefined,now:number) {
 if (plan?.giftPurchasesAvailable===false || (!plan && event.giftPurchasesAvailable===false)) return false;
 if (!tier?.sessionIds?.length) return Date.parse(event.startTime)>now;
 return tier.sessionIds.every(id=>{
   const session=event.program?.sessions.find(s=>s.id===id);
   return !!session&&!session.cancelled&&Date.parse(session.startTime)>now;
 });
}

export function selectTicketRecipients({plan,people,actor,transferable,ids,friendsOnly=false,selectionMode="explicit"}:{
 plan?:OutingPlan; people:Recipient[]; actor:string; transferable:boolean; ids?:readonly string[]; friendsOnly?:boolean; selectionMode?:TicketCheckoutSelection["selectionMode"];
}) {
 const accepted=plan?eligiblePlanRecipients(plan):people.filter(person=>person.status==='accepted');
 const roster=friendsOnly?accepted.filter(person=>person.userId!==actor):accepted;
 const me=roster.find(person=>person.userId===actor);
 const selectable=(person:Recipient)=>{
   if (person.status!=='accepted'||recipientHasPendingAccess(person)||(person.userId!==actor?!transferable:friendsOnly)) return false;
   // The friends list outside a group deliberately has no admission data.
   // Permit only a manual request. Checkout still verifies admission under lock.
   return !plan ? person.userId!==actor : person.ticketState==='none'&&person.hasTicket===false;
 };
 const available=roster.filter(selectable);
 const allowed=new Set(available.map(m=>m.userId));
 const initial=!friendsOnly&&me&&selectable(me)&&(me.attendance==='yes'||!me.attendance)?[actor]:[];
 const automatic=plan?automaticPlanRecipients(plan).map(m=>m.userId).filter(id=>allowed.has(id)):[];
 // Keep the originally selected subset. Later confirmations never opt people in.
 const stillIncluded=(id:string)=>allowed.has(id)&&(selectionMode!=='confirmed'||automatic.includes(id));
 const selected=[...new Set(ids??initial)].filter(stillIncluded).slice(0,8);
 const removed=(ids??[]).filter(id=>!stillIncluded(id));
 const allSelected=automatic.length>0&&automatic.every(id=>selected.includes(id));
 const toggleAll=()=>allSelected?selected.filter(id=>!automatic.includes(id)):[...new Set([...selected,...automatic])].slice(0,8);
 const toggle=(id:string)=>selected.includes(id)?selected.filter(value=>value!==id):
   allowed.has(id)&&selected.length<8?[...selected,id]:selected;
 const supplement=me?.ticketState==='valid'&&me.hasTicket&&!me.reserved?me.myAccessVersion:undefined;
 return {roster,selectable,available,selected,removed,automatic,allSelected,toggle,toggleAll,supplement};
}

export function recipientStatusKey(person:Recipient,actor:string) {
 if(person.ticketState==='valid') return person.userId===actor?'groups.youHaveTicket':'groups.ticket_valid';
 if(person.ticketState==='offered')return 'groups.awaitingAcceptance';
 if(person.ticketState==='processing')return 'groups.paymentInProgress';
 if(person.reserved)return 'groups.ticketReserved';
 if(person.ticketState==='expired'||person.ticketState==='used')return 'groups.ticket_'+person.ticketState;
 if(person.userId===actor&&person.myAccessStatus)return 'groups.access_'+person.myAccessStatus;
 return person.ticketState==='none'&&person.hasTicket===false?'groups.withoutTicket':'groups.verifyingAccess';
}

export type RecipientMode=NonNullable<TicketCheckoutSelection['selectionMode']>;

// A rejoin, changed answer, tier or total invalidates the buyer's confirmation.
// This snapshot lives only inside the current purchase task.
export function recipientReview(plan:OutingPlan|undefined,ids:string[],mode:RecipientMode,tier:string,total:number|undefined) {
 const members=ids.map(id=>plan?.members.find(m=>m.userId===id&&m.status==='accepted'));
 const declined=members.filter((m):m is Recipient=>m?.attendance==='no');
 const signature=JSON.stringify([plan?.id,plan?.sessionId,plan?.decisionRound,plan?.membershipId,plan?.revision,mode,tier,total,
  members.map(m=>[m?.userId,m?.membershipId,m?.attendance])]);
 const complete=!plan||!!plan.membershipId&&!!plan.revision&&members.every(m=>!!m?.membershipId&&(mode==='explicit'||m.attendance==='yes'));
 return {signature,complete,declined};
}

export function ticketCheckoutSelection(plan:OutingPlan|undefined,recipientIds:string[],selfExtra?:TicketCheckoutSelection['selfExtra'],
 selectionMode:RecipientMode='explicit',declinedConfirmedIds:string[]=[]):TicketCheckoutSelection {
 const scope=plan?.sessionId?{sessionId:plan.sessionId}:{};
 if(selfExtra)return {...scope,decisionRound:0,recipientIds,selfExtra};
 if(!plan)return {decisionRound:0,recipientIds};
 const recipientMembershipIds=recipientIds.map(id=>plan.members.find(m=>m.userId===id&&m.status==='accepted')?.membershipId??'');
 return {...scope,planId:plan.id,decisionRound:plan.decisionRound??0,recipientIds,membershipId:plan.membershipId,
   revision:plan.revision,selectionMode,recipientMembershipIds,...(declinedConfirmedIds.length?{declinedConfirmedIds}:{})};
}
type WalletEntry=components['schemas']['UserTicketResponse'];
type Offer=components['schemas']['TicketTransfer'];
export function outingTicketActions(plan:OutingPlan|undefined,actor:string|undefined,tickets:readonly WalletEntry[],transfers:readonly Offer[],now:number) {
 const person=plan?.members.find(m=>m.userId===actor&&m.status==='accepted');
 const option=plan&&exactDestination(plan);
 const session=(item:{eventId:string;sessionIds?:readonly string[]})=>!!plan?.chosenEventId&&item.eventId===plan.chosenEventId&&
   (plan.sessionId?!!item.sessionIds?.includes(plan.sessionId):!item.sessionIds?.length);
 const personal=(ticket:WalletEntry)=>!ticket.admissionBlocked&&!ticket.isValidated&&(!ticket.assignedRecipientId||ticket.assignedRecipientId===actor)&&
   !transfers.some(x=>x.ticketId===ticket.id&&x.senderId===actor&&x.status==='pending'&&Date.parse(x.expiresAt)>now);
 const entryClosed=!!option?.lastEntryAt&&Date.parse(option.lastEntryAt)<=now;
 const active=!!plan&&!!person&&admissionOpen(plan,now);
 const owned=active&&person.ticketState==='valid'?tickets.filter(ticket=>session(ticket)&&personal(ticket)&&!(Date.parse(ticket.endTime)<=now)):[];
 const otherSessionStart=person?.myAccessStatus==='other_session'&&person.myOtherSessionStart&&Number.isFinite(Date.parse(person.myOtherSessionStart))?person.myOtherSessionStart:undefined;
 const otherSession=person?.myAccessStatus==='other_session'?tickets.find(ticket=>ticket.eventId===plan?.chosenEventId&&!session(ticket)&&personal(ticket)):undefined;
 const matching=transfers.filter(x=>session(x)&&x.recipientId===actor);
 const incoming=active?matching.find(x=>x.status==='pending'&&!x.blockedReason&&Date.parse(x.expiresAt)>now):undefined;
 const blocked=matching.find(x=>x.status==='expired'&&x.blockedReason);
 const hasOrder=!!plan?.myOrderId&&!!person;
 const recoverable=!!plan?.myPendingPayment||!!plan?.myCheckoutReservation;
 const waiting=active&&!recoverable&&!incoming&&recipientHasPendingAccess(person);
 const needsWallet=active&&!owned.length&&person.ticketState==='valid';
 const checkStatus=waiting?recipientStatusKey(person,actor!):needsWallet?'groups.verifyingAccess':undefined;
 const purchaseAllowed=active&&!recoverable&&!incoming&&!checkStatus;
 const selling=purchaseAllowed&&option?.available&&option.ticketAvailability==='on_sale';
 const canGift=selling&&plan?.canGift!==false&&plan?.giftPurchasesAvailable!==false&&Date.parse(option.startTime)>now;
 const friends=canGift&&plan&&actor?selectTicketRecipients({plan,people:[],actor,transferable:true,friendsOnly:true}).available:[];
 const friendIds=new Set(friends.map(m=>m.userId));
 const canBuySelf=selling&&plan?.canBuy!==false&&person.ticketState==='none'&&person.hasTicket===false;
 const canBuyExtra=selling&&plan?.canBuy!==false&&owned.length>0&&!!person.myAccessVersion&&option.priceRon!==0;
 return {person,owned,incoming,blocked,active,hasOrder,purchaseAllowed,entryClosed,otherSession,otherSessionStart,checkStatus,friendIds,canBuySelf,canBuyExtra};
}

type PlanOffer=Parameters<typeof getTicketAvailability>[0]&{
 name:string;description?:string|null;priceRon:number;sessionIds?:readonly string[];
};
export function ticketRights(offer:PlanOffer) {
 return JSON.stringify([offer.name,offer.description??'',(offer.sessionIds??[]).slice().sort()]);
}

/** Match the whole pass to the transfer window. A cheaper pass starting
 * yesterday must not hide a transferable single-night ticket for tonight. */
export function planTicketOffers<T extends PlanOffer>(
 event:(Parameters<typeof giftWindowOpen>[0]&{ticketTypes?:readonly T[]|null})|null|undefined,
 plan:OutingPlan|undefined,now:number,mode:'friends'|'extra'|'standard',
) {
 const offers=event?.ticketTypes?.filter(type=>eligibleTicketTier(plan,type,now));
 const onSale=offers?.filter(type=>getTicketAvailability(type,now)==='available')??[];
 const types=onSale.filter(type=>mode==='friends'?!!event&&giftWindowOpen(event,type,plan,now):mode!=='extra'||type.priceRon>0)
  .sort((a,b)=>a.priceRon-b.priceRon);
 const needsChoice=new Set(types.map(ticketRights)).size>1;
 const unavailable=onSale.length&&!types.length?(mode==='friends'?'outings.v2.giftWindowClosed':'groups.ticketNotListed'):undefined;
 return {offers,types,needsChoice,unavailable};
}

export function purchaseScopeChanged(source:OutingPlan|undefined,verified:OutingPlan|undefined) {
 return !!source&&(!verified||verified.status!=='accepted'||verified.destinationInvalid||
   source.id!==verified.id||source.groupId!==verified.groupId||source.chosenEventId!==verified.chosenEventId||
   source.decisionRound!==verified.decisionRound||source.membershipId!==verified.membershipId||source.sessionId!==verified.sessionId);
}

/** Recheck the reviewed terms before handing off to paid or free checkout.
 * The server independently revalidates the final reservation under lock. */
export function currentTicketReview<T extends PlanOffer>(
 event:EventCommission&Parameters<typeof giftWindowOpen>[0]&Omit<Parameters<typeof groupTicketOfferReason>[0],'ticketTypes'>&
  {ticketTypes?:readonly T[]|null;organizerAbsorbsServiceFee?:boolean},
 plan:OutingPlan,actor:string,ids:string[],typeId:string,discount:number|undefined,extra:boolean,now:number,
) {
 const type=event.ticketTypes?.find(t=>t.id===typeId);
 if(!type||!ids.length||groupTicketOfferReason(event,actor,now)||!eligibleTicketTier(plan,type,now)||
    getTicketAvailability(type,now)!=='available'||getRemainingTicketCapacity(type)<ids.length||
    !plan.members.some(m=>m.userId===actor&&m.status==='accepted')||plan.myPendingPayment||plan.myCheckoutReservation)return;
 const cart=selectTicketRecipients({plan,people:[],actor,ids,transferable:giftWindowOpen(event,type,plan,now)});
 if(extra?!cart.supplement||ids.length!==1||ids[0]!==actor||!type.priceRon:cart.selected.length!==ids.length)return;
 const {subtotal,fee,total}=checkoutTotals(event,{[type.id]:ids.length},discount);
 const review=recipientReview(plan,ids,'explicit',typeId,total);
 if(!extra&&!review.complete)return;
 return JSON.stringify([ticketRights(type),subtotal,fee,total,extra?cart.supplement:review.signature]);
}
export type OutingCheckoutRecovery = {
 kind:'review_selection'|'review_outing'|'review_extra'|'pending_access'|'existing_payment'|'gift_window_closed'|'uncertain';
 messageKey:string;
 actionKey:string;
 orderId?:string;
};
export function outingCheckoutRecovery(cause:unknown):OutingCheckoutRecovery|undefined {
 if(!cause||typeof cause!=='object')return;
 const error=cause as Record<string,unknown>;
 const data=error.data&&typeof error.data==='object'?error.data as Record<string,unknown>:error;
 const code=[data.error,data.code,error.code,error.title,error.detail].find(value=>value==='OUTING_RECIPIENTS_CHANGED'||value==='TICKET_GIFT_WINDOW_CLOSED');
 if(code==='TICKET_GIFT_WINDOW_CLOSED')return {kind:'gift_window_closed',messageKey:'outings.v2.giftWindowClosed',actionKey:'outings.v2.reviewSelection'};
 if(code!=='OUTING_RECIPIENTS_CHANGED')return;
 const reason=data.reason;
 if(reason==='outing_changed')return {kind:'review_outing',messageKey:'outings.v2.destinationChanged',actionKey:'groups.viewOuting'};
 if(reason==='additional_ticket_confirmation')return {kind:'review_extra',messageKey:'outings.v2.extraNeedsConfirmation',actionKey:'outings.v2.reviewSelection'};
 if(reason==='existing_payment'){
  const orderId=typeof data.orderId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.orderId)?data.orderId:undefined;
  return orderId?{kind:'existing_payment',messageKey:'outings.v2.existingPayment',actionKey:'outings.v2.checkingPayment',orderId}
   :{kind:'pending_access',messageKey:'outings.v2.pendingAccess',actionKey:'outings.v2.reviewSelection'};
 }
 if(reason==='pending_access')return {kind:'pending_access',messageKey:'outings.v2.pendingAccess',actionKey:'outings.v2.reviewSelection'};
 return {kind:'review_selection',messageKey:'outings.v2.recipientChanged',actionKey:'outings.v2.reviewSelection'};
}
export function relevantOutingPlans(plans:readonly OutingPlan[],now=Date.now()) {
 const date=(p:OutingPlan)=>p.outingDate??p.candidateDates?.[0]?.date;
 const day=planningToday(new Date(now));
 const past=(p:OutingPlan)=>!!date(p)&&date(p)! < day;
 return [...plans].sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')||Number(past(a))-Number(past(b))||(date(a)??'9999').localeCompare(date(b)??'9999'));
}
export const outingExperienceCopy={
 en:{
  reviewSelection:'Review selection',destinationChanged:'The outing’s destination has changed. Open the outing and choose tickets for the current event.',
  extraNeedsConfirmation:'Someone selected already has a ticket. Review the selection and confirm if you want an additional ticket.',
  existingPayment:'An existing payment is still being checked for this selection. Check it before starting another purchase.',
  pendingAccess:'Someone selected has a payment or ticket offer in progress. Review the recipients before continuing.',
  planWithFriends:'Plan with friends',proposeShort:'Propose',knownNoTicket:'No ticket for this event',limitedSeats:'Not enough tickets for this selection. Choose fewer people or another ticket type.',
  responseDetails:'Friends’ answers',notAnswered:'Not answered yet',proposalLimit:'All 8 proposal places are in use.',
  giftWindowClosed:'Tickets for friends are unavailable once entry codes are prepared or the event starts. You can still get your own ticket.',
  offlineTransferClosed:'This entry code has already been prepared for the scanner. It can no longer be transferred; the ticket stays in the buyer’s account.',
  eventTransferClosed:'The event has started, so this ticket can no longer be transferred. It stays in the buyer’s account.',
  cancelled:'This event has been cancelled.',orders:'View my order',continueOne:'Continue · 1 ticket',
  ticketOptions:'Tickets & destination',checkingPayment:'Check your payment',unavailable:'Tickets are not available right now.',invitationConfirmed:'Join the plan to see your friends and get your tickets. Accepting does not make a purchase.',
  giftFrom:'{{name}} got you a ticket for {{event}}.',
  tickets:'Get tickets',
  self:'Your ticket',processing:'Payment is being checked',pendingTicket:'Sent to {{name}} · awaiting acceptance',acceptedTicket:'Received by {{name}}',returnedTicket:'{{name}} · ticket stays with you',
  invited:'{{name}} invited you',confirmed:'Your night, together.',chooseDestination:'Mark your favourites. As creator, you choose the destination.',yourPreference:'Choose every event you would go to.',chooseNight:'See who can make it, then choose the night.',yourNights:'Tell your friends when you can go.',waiting:'Your answers are saved. Waiting for the creator’s choice.',
  people:'Who’s coming',pending:'{{count}} invited · awaiting a reply',more:'Plan options',choose:'Choose the destination',chooseNightAction:'Choose the night',review:'Review choice',confirm:'Confirm destination',missing:'Some friends have not confirmed this option. You can still confirm; their answers stay unchanged.',proposedBy:'Proposed by {{name}}',responses:'{{yes}} would go · {{maybe}} also works',noProposals:'Where should the night take you?',noProposalsHint:'Add an event for this night. Your friends can suggest one too.',
  known:'We know the night',together:'Choose together',optional:'Optional',invite:'Invite to this event',inviteHint:'The destination is confirmed. Your friends decide whether to join; nothing is reserved or charged.',deadlineOptional:'Add a response deadline',noDeadline:'No response deadline',
  recipients:'Who are the tickets for?',recipientsHint:'One ticket per person. Friends accept their tickets in Spottr after payment.',unknown:'Ticket status not shared',needs:'Asked for a ticket',selectNeeds:'Select friends who need tickets',continue:'Continue · {{count}} tickets',friendsTickets:'Get tickets for friends',ticketStatus:'Share my ticket status',needTicket:'I need a ticket',privateTicket:'Your ticket information stays private unless you choose to share it.',incoming:'A friend sent you a ticket',acceptTicket:'Accept your ticket',transferHint:'Declining a ticket does not refund the purchase. The buyer keeps it until you accept.',reviewRecipients:'Tickets for',recipientChanged:'This selection is no longer available. Review the recipients or your existing payment before trying again.',
  about:'About this night',previous:'Earlier destination',outcome:'The plan does not reserve or buy tickets.',all:'See all',saving:'Saving…',noPhotos:'Event image unavailable',
 },
 ro:{
  reviewSelection:'Verifică selecția',destinationChanged:'Destinația ieșirii s-a schimbat. Deschide ieșirea și alege bilete pentru evenimentul actual.',
  extraNeedsConfirmation:'Cineva selectat are deja bilet. Verifică selecția și confirmă dacă dorești un bilet suplimentar.',
  existingPayment:'O plată existentă este încă în verificare pentru această selecție. Verific-o înainte să începi o altă cumpărare.',
  pendingAccess:'Cineva selectat are o plată sau un bilet oferit în curs. Verifică destinatarii înainte să continui.',
  planWithFriends:'Planifică cu prietenii',proposeShort:'Propune',knownNoTicket:'Fără bilet pentru acest eveniment',limitedSeats:'Nu mai sunt suficiente bilete pentru această selecție. Alege mai puține persoane sau alt tip de bilet.',
  responseDetails:'Răspunsurile prietenilor',notAnswered:'Încă nu a răspuns',proposalLimit:'Toate cele 8 locuri pentru propuneri sunt ocupate.',
  giftWindowClosed:'Biletele pentru prieteni nu mai sunt disponibile după pregătirea codurilor de acces sau începerea evenimentului. Îți poți lua în continuare propriul bilet.',
  offlineTransferClosed:'Acest cod de acces a fost deja pregătit pentru scanare. Biletul nu mai poate fi transferat și rămâne în contul cumpărătorului.',
  eventTransferClosed:'Evenimentul a început, așa că biletul nu mai poate fi transferat. Rămâne în contul cumpărătorului.',
  cancelled:'Acest eveniment a fost anulat.',orders:'Vezi comanda mea',continueOne:'Continuă · 1 bilet',
  ticketOptions:'Bilete și destinație',checkingPayment:'Verifică plata',unavailable:'Biletele nu sunt disponibile acum.',invitationConfirmed:'Intră în plan ca să vezi prietenii și să ajungi la bilete. Acceptarea nu înseamnă cumpărare.',
  giftFrom:'{{name}} ți-a luat un bilet la {{event}}.',
  tickets:'Ia bilete',
  self:'Biletul tău',processing:'Verificăm plata',pendingTicket:'Trimis către {{name}} · așteaptă acceptarea',acceptedTicket:'Primit de {{name}}',returnedTicket:'{{name}} · biletul rămâne la tine',
  invited:'{{name}} te-a invitat',confirmed:'Seara voastră, împreună.',chooseDestination:'Alege-ți favoritele. Ca inițiator, tu confirmi destinația.',yourPreference:'Alege toate evenimentele la care ai merge.',chooseNight:'Vezi cine poate veni, apoi alege seara.',yourNights:'Spune-le prietenilor când poți ieși.',waiting:'Răspunsurile tale sunt salvate. Așteptăm alegerea creatorului.',
  people:'Cu cine ieși',pending:'{{count}} invitați · așteptăm răspunsul',more:'Opțiunile planului',choose:'Alege destinația',chooseNightAction:'Alege seara',review:'Verifică alegerea',confirm:'Confirmă destinația',missing:'Unii prieteni nu au răspuns sau nu pot veni. Poți confirma; răspunsurile lor rămân neschimbate.',proposedBy:'Propus de {{name}}',responses:'{{yes}} ar merge · {{maybe}} acceptă și varianta',noProposals:'Unde vă poartă seara?',noProposalsHint:'Propune un eveniment pentru această seară. Și prietenii pot adăuga variante.',
  known:'Știm seara',together:'Alegem împreună',optional:'Opțional',invite:'Invită la acest eveniment',inviteHint:'Destinația este confirmată. Prietenii aleg dacă vin; nu se rezervă și nu se plătește nimic.',deadlineOptional:'Adaugă un termen pentru răspunsuri',noDeadline:'Fără termen de răspuns',
  recipients:'Pentru cine sunt biletele?',recipientsHint:'Un bilet de persoană. Prietenii acceptă biletele în Spottr după plată.',unknown:'Situația biletului este privată',needs:'A cerut un bilet',selectNeeds:'Selectează prietenii care au nevoie',continue:'Continuă · {{count}} bilete',friendsTickets:'Ia bilete pentru prieteni',ticketStatus:'Partajează situația biletului meu',needTicket:'Am nevoie de un bilet',privateTicket:'Situația biletului rămâne privată dacă nu alegi să o partajezi.',incoming:'Un prieten ți-a trimis un bilet',acceptTicket:'Acceptă biletul',transferHint:'Refuzul nu rambursează achiziția. Biletul rămâne la cumpărător până îl accepți.',reviewRecipients:'Bilete pentru',recipientChanged:'Selecția nu mai este disponibilă. Verifică destinatarii sau plata existentă înainte să reîncerci.',
  about:'Despre seara asta',previous:'Destinația anterioară',outcome:'Planul nu rezervă și nu cumpără bilete.',all:'Vezi toate',saving:'Se salvează…',noPhotos:'Fotografia nu este disponibilă',
 }
};
