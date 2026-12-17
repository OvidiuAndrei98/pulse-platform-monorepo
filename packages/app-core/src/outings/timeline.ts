import {planningBoundary,planningToday,type OutingPlan} from './model';
import {shiftCalendarDay,validCalendarDay} from '../events/discoveryFilters';

export function exactDestination(plan:OutingPlan) {
  if(!plan.chosenEventId)return;
  return plan.options?.find(o=>o.eventId===plan.chosenEventId && o.sessionId===plan.sessionId);
}

export function remainingDates(plan:OutingPlan,now:number) {
  const today=planningToday(new Date(now));
  return (plan.candidateDates??[]).filter(d=>validCalendarDay(d.date)&&d.date>=today);
}

export function endsAt(plan:OutingPlan) {
  const expiry=Date.parse(plan.expiresAt);
  const target=exactDestination(plan);
  if(plan.chosenEventId && !plan.destinationInvalid && plan.lifecycle!=='cancelled'){
    const end=plan.endsAt??target?.endTime;
    return end?Math.min(expiry,Date.parse(end)):expiry;
  }
  if(!plan.outingDate||!validCalendarDay(plan.outingDate))return expiry;
  return Math.min(expiry,Date.parse(planningBoundary(shiftCalendarDay(plan.outingDate,1))));
}

export function isPast(plan:OutingPlan,now:number) {
  if(plan.closedAt||plan.successorId||plan.phase==='history'||plan.lifecycle==='completed'||endsAt(plan)<=now)return true;
  return !plan.outingDate && !!plan.candidateDates?.length && !remainingDates(plan,now).length;
}

export function admissionOpen(plan:OutingPlan,now:number) {
  const o=exactDestination(plan);
  return !!o && plan.status==='accepted' && !plan.destinationInvalid && !isPast(plan,now) &&
    plan.lifecycle!=='cancelled' && o.available && (!o.eventStatus||o.eventStatus==='published') &&
    !!o.title?.trim() && Number.isFinite(Date.parse(o.startTime)) && endsAt(plan)>now &&
    (!o.lastEntryAt||Date.parse(o.lastEntryAt)>now) && (!plan.lastEntryAt||Date.parse(plan.lastEntryAt)>now);
}

export function planRank(plan:OutingPlan,now:number) {
  if(plan.status!=='accepted'||isPast(plan,now))return;
  const event=exactDestination(plan);
  const valid=!!event && !plan.destinationInvalid && plan.lifecycle!=='cancelled' &&
    (!event.eventStatus||event.eventStatus==='published') && !!event.title?.trim();
  const start=valid?Date.parse(event.startTime):NaN;
  const live=valid && start<=now && endsAt(plan)>now;
  const date=plan.outingDate??remainingDates(plan,now).map(d=>d.date).sort()[0];
  if(!date&&!valid)return;
  const rank=valid?0:plan.chosenEventId||plan.destinationInvalid?1:(plan.eligibleProposalCount??plan.options.length)>0?2:3;
  return {plan,phase:live?0:plan.outingDate?1:2,date:live?'':date??'',rank,
    time:(valid?start:Date.parse(plan.decisionAt??''))||Infinity};
}

export function nextPlan(plans:readonly OutingPlan[],now:number) {
  return plans.map(plan=>planRank(plan,now)).filter(value=>value!==undefined).sort((a,b)=>
    a.phase-b.phase || a.date.localeCompare(b.date) || a.rank-b.rank || a.time-b.time ||
    (a.plan.groupId??'').localeCompare(b.plan.groupId??'') || a.plan.id.localeCompare(b.plan.id))[0]?.plan;
}

// Each authenticated store has its own clock. Local wall clock changes after synchronization
// cannot reopen a closed vote. A legacy server without a timestamp uses the device fallback.
export class OutingClock {
  private reference?:{at:number;tick:number};
  constructor(private readonly ticks=()=>Date.now()){}
  sync(iso?:string){
    const at=Date.parse(iso??'');
    if(Number.isFinite(at))this.reference={at,tick:this.ticks()};
  }
  now=()=>this.reference?this.reference.at+Math.max(0,this.ticks()-this.reference.tick):Date.now();
}
