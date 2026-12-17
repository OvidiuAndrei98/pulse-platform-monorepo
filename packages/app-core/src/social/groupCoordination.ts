import {shiftCalendarDay} from '../events/discoveryFilters';
import {venueTime,wallTime} from '../events/dateTimeValues';
import {validPlanningDate,type OutingPlan} from '../outings/model';
import {admissionOpen,exactDestination,isPast,remainingDates} from '../outings/timeline';
import {currentProposal} from './groupPresentation';
import {arrivalStates} from '../outings/presentation';
import type {GroupsStore} from './groups';

export {isPast,remainingDates};
export type CoordinationProps = {
  plan:OutingPlan;
  store:GroupsStore;
  actor?:string;
  groupId:string;
  busy:boolean;
  open:(id:string)=>void;
};
export function coordination(plan:OutingPlan,actor:string|undefined,now:number) {
  const owner=!!actor&&plan.ownerId===actor;
  const member=plan.members.find(m=>m.userId===actor&&m.status==='accepted');
  const current=!!member&&plan.status==='accepted'&&!isPast(plan,now);
  const event=exactDestination(plan);
  const enabled=current&&!!plan.membershipId&&!!plan.serverNow;
  const operational=enabled&&admissionOpen(plan,now)&&plan.canRespond!==false;
  const date=plan.outingDate;
  const moved=plan.destinationChange?.change==='moved'?plan.destinationChange:undefined;
  const eligible=(day?:string)=>!!day&&validPlanningDate(day,new Date(now));
  const alternative=enabled&&owner&&!!plan.canCreateSuccessor&&plan.lockReason!=='payment'&&plan.lockReason!=='checking';
  const conflict=plan.locked||plan.destinationInvalid||plan.lifecycle==='cancelled';
  return {
    member,event,current,
    rename:enabled&&owner&&eligible(date)&&!!plan.city,
    meeting:operational&&owner,
    arrival:operational&&member?.attendance==='yes'?arrivalStates.filter(v=>v!=='not_coming'):[],
    declare:enabled&&(plan.declaredTicket||operational&&(event?.ticketAvailability==='external'||member?.ticketState==='unknown')),
    reopen:current&&owner&&!!plan.chosenEventId&&!plan.locked&&plan.canReopen!==false,
    edit:current&&owner&&!plan.locked&&plan.canChangeContext!==false,
    replace:alternative&&conflict&&eligible(date)?date:undefined,
    separate:alternative&&eligible(moved?.eventDate)&&moved?.eventDate!==date?moved?.eventDate:undefined,
    city:moved?.eventCity??plan.city,
    candidates:!date&&current?remainingDates(plan,now):[],
    canPickDate:enabled&&owner&&plan.canDecide===true&&!date,
  };
}

export function meetingDraft(plan:OutingPlan,place:string,clock:string){
  const day=plan.outingDate;
  if(!day||place.trim().length>160)return;
  if(!clock)return {place:place.trim()};
  if(!place.trim()||!/^([01]\d|2[0-3]):[0-5]\d$/.test(clock))return;
  const date=clock<'06:00'?shiftCalendarDay(day,1):day;
  const at=venueTime(date+'T'+clock,plan.meetingAt);
  const event=exactDestination(plan);
  if(!at||[plan.expiresAt,plan.endsAt,plan.lastEntryAt,event?.endTime,event?.lastEntryAt].some(end=>end&&Date.parse(at)>=Date.parse(end)))return;
  return {place:place.trim(),at};
}

export const meetingClock=(plan:OutingPlan)=>wallTime(plan.meetingAt).slice(11);
export type PlanEdit='rename'|'replace'|'separate'|'meeting'|'declare';
export function saveCoordination(props:CoordinationProps,action:PlanEdit,text:string,clock:string){
  const {plan,store,groupId,actor}=props;
  const latest=store.getSnapshot().groups.find(g=>g.id===groupId);
  const current=latest?.outings.find(p=>p.id===plan.id);
  if(!current||latest?.membershipId!==plan.membershipId||current.revision!==plan.revision||current.decisionRound!==plan.decisionRound)return;
  const rights=coordination(current,actor,store.now());
  if(!rights[action])return;
  switch(action){
    case 'rename':return store.editContext(groupId,plan.id,{revision:plan.revision!,title:text.trim(),date:plan.outingDate,city:plan.city!});
    case 'meeting':{
      const payload=meetingDraft(plan,text,clock);
      if(payload)return store.planAction(groupId,plan.id,'meeting',payload);
      return;
    }
    case 'declare':return store.planAction(groupId,plan.id,'ticket-status',{declaredTicket:!plan.declaredTicket,shareStatus:!!rights.member?.ticketStatusShared,needsTicket:!!rights.member?.needsTicket});
    case 'separate':
    case 'replace':
      return store.createOuting(groupId,{date:rights[action],city:action==='replace'?plan.city:rights.city,predecessorId:plan.id,predecessorRevision:plan.revision});
  }
}

export type Replacement={replaceSession?:true;replaceEventId?:string};
export function proposalSlot(plan:OutingPlan|undefined,actor:string|undefined,eventId:string,now:number) {
  const prior=plan?.options.find(o=>o.eventId===eventId);
  const atLimit=!!plan&&plan.options.length>=8;
  const owner=!!plan?.serverNow&&plan.ownerId===actor&&!plan.locked&&!plan.chosenEventId&&!!plan.revision;
  const retired=atLimit&&owner&&!prior?plan.options.find(o=>!currentProposal(plan,o,now)):undefined;
  const canReplace=owner&&!!prior;
  const existingTime=wallTime(prior?.startTime).slice(11);
  return {prior,existingTime,canReplace,retired,full:atLimit&&!retired&&!prior};
}
