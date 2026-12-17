import type {Copy} from '../i18n/translate';
import {eventMonthScale} from '../events/dateFormat';
import {admissionOpen,isPast} from '../outings/timeline';
import {planningSessions,planningCityKey,type OutingPlan} from '../outings/model';
import type {GroupMessage,FriendGroup,SharedEvent} from './groups';
import {groupMessageDay,changeNotice,decisionState,groupEventReferencePresentation,groupEventStamp,groupNightDate} from './groupPresentation';

type AccessRoute='tickets'|'event'|'wallet'|'order'|'plan';
type Access={label:string;route:AccessRoute};
type CardInput={
 group:FriendGroup;actor?:string;event?:SharedEvent;message?:GroupMessage;compact?:boolean;wasChosen?:boolean;
 now:number;timeZone:'Europe/Bucharest';language:string;copy:Copy;offline?:boolean;
};

function personalAccess(plan:OutingPlan,actor:string,active:boolean,cancelled:boolean,copy:Copy,language:string):Access|undefined {
 const member=plan.members.find(m=>m.userId===actor&&m.status==='accepted');
 if(!member)return;
 const access=(route:AccessRoute,key:string)=>({route,label:copy('groups.'+key)});
 const ticket=member.ticketState;
 const valid=(ticket==='valid'||(!ticket&&member.hasTicket))&&!member.myAccessStatus;
 if(cancelled){
  if(plan.myOrderId)return access('order','viewOrder');
  return valid||ticket==='used'||member.myAccessStatus?access('wallet','ticketStatus'):access('event','detailsLink');
 }
 if(valid)return active?access('wallet','myTicket'):access('wallet','ticketStatus');
 if(!active)return plan.myOrderId?access('order','viewOrder'):ticket==='used'?access('wallet','ticket_used'):undefined;
 if(ticket==='used')return access('wallet','ticket_used');
 if(plan.lockReason==='checking'||member.myAccessStatus==='other_session')return access('plan','checkAccess');
 const existing=[plan.myPendingPayment,plan.myCheckoutReservation,ticket==='offered'].filter(Boolean).length;
 if(existing>1)return access('plan','detailsLink');
 if(plan.myPendingPayment)return access('plan','viewPayment');
 if(ticket==='offered')return access('plan','viewOffer');
 if(plan.myCheckoutReservation)return access('plan','resumePayment');
 if(member.reserved||ticket==='processing')return access('plan','ticket_processing');
 if(plan.myOrderId)return access('order','viewOrder');
 const option=plan.options.find(o=>o.eventId===plan.chosenEventId&&o.sessionId===plan.sessionId);
 if(ticket==='unknown'||!ticket&&typeof member.hasTicket!=='boolean')return access('plan','checkAccess');
 switch(option?.ticketAvailability){
  case 'on_sale':return plan.canBuy===false?access('plan','detailsLink'):access('tickets','ticketEntry');
  case 'external':return access('event','externalSite');
  case 'sold_out':return access('event','soldOutShort');
  case 'sales_ended':return access('event','saleOver');
  case 'upcoming':return option.salesStartAt?{route:'event',label:copy('groups.salesFrom',{date:groupNightDate(groupMessageDay(option.salesStartAt),language)})}:access('event','saleLater');
  default:return access('event','checkAccess');
 }
}

/** A per-viewer projection. No private action or answer is written to a chat message. */
export function chatEventCard({group,actor,event,message,compact=false,wasChosen,now,timeZone,language,copy,offline}:CardInput){
 if(!actor||group.status!=='accepted'||!group.members.some(m=>m.userId===actor&&m.status==='accepted')
  ||message&&message.seq<=group.visibleAfterSeq)return;
 if(!event||message?.eventId&&message.eventId!==event.id||!['published','cancelled','postponed'].includes(event.status))return;
 const binding=groupEventReferencePresentation(event,message,group.outings,compact,wasChosen,now);
 const {plan,option,state}=binding;
 const id=message?.id,idea=!message?.outingId;
 const cancelled=state==='event-cancelled'||event.status==='cancelled'||option?.eventStatus==='cancelled';
 const postponed=event.status==='postponed'||option?.eventStatus==='postponed';
 const previous=state==='previous'||state==='alternative';
 const changed=plan?.destinationChange;
 const sameSession=plan?.chosenEventId!==event.id||plan.sessionId===option?.sessionId;
 const invalid=plan?.destinationInvalid||!sameSession;
 const gatesClosed=!!option?.lastEntryAt&&Date.parse(option.lastEntryAt)<=now||!!plan?.lastEntryAt&&Date.parse(plan.lastEntryAt)<=now;
 const past=Date.parse(option?.endTime??event.endTime)<=now||!!plan&&isPast(plan,now);
 const stopped=plan?.lifecycle==='cancelled';
 const member=plan?.members.find(m=>m.userId===actor&&m.status==='accepted');
 const allowed=!!plan&&!!member&&plan.status==='accepted'&&(!plan.groupId||plan.groupId===group.id)&&(!plan.membershipId||group.membershipId===plan.membershipId);
 const canonical=!!message&&message.referenceMessageId===id&&(!option?.referenceMessageId||option.referenceMessageId===id);
 const primary=!compact&&(idea||canonical&&(!binding.reduced||cancelled||postponed||!!invalid&&!!changed||stopped));
 const canReadPlan=allowed&&canonical&&!compact;
 const active=canReadPlan&&primary&&!cancelled&&!postponed&&!past&&!stopped&&!invalid&&!previous&&!offline&&!gatesClosed;
 const chosen=state==='chosen'&&active&&!!plan&&admissionOpen(plan,now);
 const compare=state==='comparing'&&active;
 const attendance=chosen?decisionState(plan,actor,{group,now}):undefined;
 const supporters=compare?decisionState(plan,actor,{group,now,eventId:event.id}):undefined;
 const coming=attendance?.choices.find(c=>c.value==='yes')?.members??[];
 const nights=idea&&!cancelled&&!postponed&&!past&&!offline?planningSessions(event,undefined,new Date(now)).filter(s=>!s.lastEntryAt||Date.parse(s.lastEntryAt)>now):[];
 const matching=nights.length===1?group.outings.find(p=>p.status==='accepted'&&p.outingDate===nights[0]?.date&&planningCityKey(p.city)===planningCityKey(event.city)&&!['completed','cancelled'].includes(p.lifecycle??'')&&Date.parse(p.expiresAt)>now):undefined;
 const propose=nights.length?copy(matching?.chosenEventId?'groups.viewOuting':matching?.options.length?'groups.addIdea':nights.length>1?'groups.chooseNight':'groups.addToVote'):undefined;
 const canManage=canReadPlan&&plan.ownerId===actor&&!plan.locked&&!past&&(!stopped||cancelled)&&!offline;
 const canMove=canManage&&plan.canChangeContext!==false&&invalid&&!cancelled&&!postponed&&changed?.change==='moved'&&changed.decisionRound===plan.decisionRound
  && (!!changed.eventDate&&changed.eventDate!==plan.outingDate||!!changed.eventCity&&planningCityKey(changed.eventCity)!==planningCityKey(plan.city));
 // A plan may have several former destinations. Only an explicit, viewer-scoped
 // match can identify a ticket for this exact old card.
 const previousTicket=state==='previous'&&plan?.previousEvents?.some(old=>old.hasTicket===true&&old.eventId===event.id&&
  old.sessionId===(message?.outingContext?.sessionId??option?.sessionId));
 const access=allowed&&!previous&&plan.chosenEventId===event.id&&!offline
  ?personalAccess(plan,actor,!!chosen,cancelled||postponed||!!invalid,copy,language)
  :allowed&&!offline&&previousTicket?{route:'wallet' as const,label:copy('groups.ticketStatus')}:undefined;
 const tag=cancelled?'cancelTag':postponed?'postponed':offline?'offlineCard':stopped?'outingCancelled':past?'completed':invalid?'rescheduled':gatesClosed?'gateClosed':state==='previous'?'previousPlan':state==='alternative'?'notChosen':undefined;
 const restriction=tag?copy('groups.'+tag):undefined;
 const showChange=allowed&&canonical&&!previous&&!!changed&&plan?.chosenEventId===event.id&&changed.decisionRound===plan.decisionRound;
 const old=showChange&&!cancelled&&!postponed&&!invalid&&changed.previousStartTime?groupEventStamp(changed.previousStartTime,language)?.time:undefined;
 const start=showChange&&changed.startTime||option?.startTime||event.startTime;
 const date=postponed?undefined:groupEventStamp(start,language);
 const monthLabel=date?.month.replace(/\.$/,'').toUpperCase()??'';
 const stamp=date&&{...date,monthLabel,monthScale:eventMonthScale(monthLabel)};
 const oldTime=old!==stamp?.time?old:undefined;
 const title=option?.title||event.title,location=showChange&&changed.location||option?.location||event.location||event.city;
 const priorStamp=state==='previous'?groupEventStamp(message?.outingContext?.startTime||option?.startTime||event.startTime,language,now):undefined;
 const previousMeta=state==='previous'?[
  priorStamp&&[priorStamp.day,priorStamp.month,priorStamp.year].filter(Boolean).join(' '),
  message?.outingContext?.location||option?.location||event.location||event.city
 ].filter(Boolean).join(' · '):undefined;
 const reconfirm=!!(chosen&&showChange&&changed.reconfirm&&!attendance?.current);
 const explanation=cancelled?copy('groups.cancelledShort'):postponed?copy('groups.noDate'):stopped?copy('groups.eventStillOn'):
  showChange&&changed.change==='time'?copy('groups.timeChanged'):showChange&&changed.change==='location'?copy('groups.locationChanged'):
  showChange&&changed.change!=='chosen'?changeNotice(changed,language,copy,true):
  member?.myAccessStatus==='other_session'?copy('groups.wrongNight'):undefined;
 const notice=[explanation,reconfirm?copy('groups.stillComing'):''].filter(Boolean).join(' ');
 const accessibleLabel=[title,location,stamp?.day,stamp?.month,oldTime?copy('groups.changedTime',{time:stamp?.time??'',old:oldTime}):stamp?.time,restriction,notice].filter(Boolean).join(', ');
 return {...binding,id,previousMeta,primary,idea,nights,matching,propose,access,restriction,notice,title,location,stamp,oldTime,
  imageUrl:option?.imageUrl||event.imageUrl,coming,answer:attendance?.current,accessibleLabel,timeZone,chosen,compare,
  canRespond:!!attendance?.canVote,canSupport:!!supporters?.canVote,canChoose:!!supporters&&canManage&&plan.canDecide!==false&&!plan.chosenEventId&&!!option?.available,
  canReopen:canManage&&plan.canReopen!==false&&!!plan.chosenEventId,canMove,
  alternative:canManage&&(invalid||cancelled)&&!!plan.chosenEventId,disabled:!!offline,cancelled};
}

