import { eventCities } from '../events/constants';
import { productToday, productMidnight, shiftCalendarDay, validCalendarDay } from '../events/discoveryFilters';
import type { components } from '@packages/api-client/schema';

export type OutingPlan = components['schemas']['OutingPlan'];
export type TicketTransfer = components['schemas']['TicketTransfer'];
export type PlanDraft = components['schemas']['CreateOutingPlan'];
export type EventProgram = components['schemas']['EventProgram'];
export type PlanningSession = Omit<components['schemas']['EventSession'], 'id'> & { id?: string };
export type PlanEvent = { id: string; title: string; startTime: string; endTime: string; locationName: string; city: string; bannerUrl?:string; program?:EventProgram; checkProgram?:boolean; ticketTypes?:components['schemas']['TicketTypeResponse'][] };
export type PickedEvent = PlanEvent & { outingDate?:string; sessionId?:string; sessionStartTime?:string };
export type PlanFriend = { id: string; username: string; avatarUrl?:string };
export type OutingsRequest = <T>(path: string, method: 'GET' | 'POST', body?: unknown, signal?: AbortSignal) => Promise<T>;
export type OutingsState = {
  plans: OutingPlan[]; transfers: TicketTransfer[];
  events: PlanEvent[]; friends: PlanFriend[]; friendsError: string | null; catalogPending: boolean; moreEvents: boolean;
  pending: boolean; refreshing: boolean; working: boolean; error: string | null; notice: string | null;
  sourceEvent: PlanEvent | null; sourcePending: boolean; sourceError: string | null;
};
const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isOutingId = (value: unknown): value is string => typeof value === 'string' && idPattern.test(value);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const date = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value));
function invalid(): never { throw new Error('INVALID_RESPONSE'); }
const answers=['yes','maybe','no'];
function validReactions(value:unknown):boolean {
  return Array.isArray(value)&&value.length<=8&&value.every(r=>record(r)&&isOutingId(r.userId)&&answers.includes(String(r.answer)))&&new Set(value.map(r=>r.userId)).size===value.length;
}
function validPlanningData(p:Record<string,unknown>) {
  for(const key of ['myPendingPayment','myCheckoutReservation']){const payment=p[key];if(payment!==undefined&&(!record(payment)||!isOutingId(payment.orderId)||payment.sessionId!==undefined&&(typeof payment.sessionId!=='string'||!/^cs_[A-Za-z0-9_]+$/.test(payment.sessionId))))return false;}
  if(p.revision!==undefined&&(!Number.isSafeInteger(p.revision)||Number(p.revision)<1)||p.decisionAt!==undefined&&!date(p.decisionAt)||p.meetingAt!==undefined&&!date(p.meetingAt)||p.meetingPoint!==undefined&&(typeof p.meetingPoint!=='string'||p.meetingPoint.length>160))return false;
  if(p.myBudgetRon!==undefined&&(typeof p.myBudgetRon!=='number'||!Number.isFinite(p.myBudgetRon)||p.myBudgetRon<0)||p.budgetCount!==undefined&&(!Number.isInteger(p.budgetCount)||Number(p.budgetCount)<0||Number(p.budgetCount)>8))return false;
  if(p.candidateDates!==undefined&&(!Array.isArray(p.candidateDates)||p.candidateDates.length>3||!p.candidateDates.every(d=>record(d)&&validCalendarDay(d.date)&&validReactions(d.responses))))return false;
  if(p.previousEvents!==undefined&&(!Array.isArray(p.previousEvents)||!p.previousEvents.every(e=>record(e)&&isOutingId(e.eventId)&&typeof e.title==='string'&&date(e.changedAt)
       &&(e.sessionId===undefined||isOutingId(e.sessionId))&&(e.hasTicket===undefined||typeof e.hasTicket==='boolean'))))return false;
  return true;
}
export function parsePlans(value: unknown): OutingPlan[] {
  if (!Array.isArray(value)) return invalid();
  for (const p of value) {
    if (!record(p) || !isOutingId(p.id) || !isOutingId(p.ownerId) || typeof p.title !== 'string' || !date(p.expiresAt) || !['pending', 'accepted'].includes(String(p.status)) ||
      p.chosenEventId !== undefined && !isOutingId(p.chosenEventId) || !Array.isArray(p.members) || !Array.isArray(p.options)) return invalid();
    if(!validPlanningData(p)||p.outingDate!==undefined&&!validCalendarDay(p.outingDate)||p.city!==undefined&&(typeof p.city!=='string'||p.city.length>80))return invalid();
    if (p.sessionId !== undefined && !isOutingId(p.sessionId) || p.membershipId !== undefined && !isOutingId(p.membershipId) ||
      p.destinationInvalid !== undefined && typeof p.destinationInvalid !== 'boolean') return invalid();
    for (const m of p.members) if (!record(m) || !isOutingId(m.userId) || typeof m.username !== 'string' || !['pending', 'accepted'].includes(String(m.status)) || m.voteEventId !== undefined && !isOutingId(m.voteEventId) || m.hasTicket!==undefined&&typeof m.hasTicket!=='boolean' ||
      m.hasEntered !== undefined && typeof m.hasEntered !== 'boolean' || m.reserved !== undefined && typeof m.reserved !== 'boolean' ||
      m.myAccessVersion !== undefined && (typeof m.myAccessVersion !== 'string' || !/^[0-9a-f]{64}$/.test(m.myAccessVersion)) ||
      m.myAccessStatus !== undefined && !['refunded','transferred','other_session','revoked'].includes(String(m.myAccessStatus)) ||
      m.hasPreviousTicket!==undefined&&typeof m.hasPreviousTicket!=='boolean'||m.avatarUrl!==undefined&&typeof m.avatarUrl!=='string'||m.arrivalStatus!==undefined&&!['not_set','leaving_soon','on_way','arrived','not_coming'].includes(String(m.arrivalStatus))) return invalid();
    for (const o of p.options) if (!record(o) || !isOutingId(o.eventId) || o.referenceMessageId!==undefined&&!isOutingId(o.referenceMessageId) || typeof o.title !== 'string' || typeof o.location !== 'string' || !date(o.startTime) || typeof o.available !== 'boolean' ||
      o.sessionId !== undefined && !isOutingId(o.sessionId) || o.endTime !== undefined && !date(o.endTime) || o.lastEntryAt !== undefined && !date(o.lastEntryAt) ||
      o.proposedBy!==undefined&&!isOutingId(o.proposedBy)||o.priceRon!==undefined&&(typeof o.priceRon!=='number'||!Number.isFinite(o.priceRon)||o.priceRon<0)||
      o.ticketAvailability!==undefined&&!['on_sale','upcoming','sold_out','sales_ended','external','unavailable'].includes(String(o.ticketAvailability))||o.reactions!==undefined&&!validReactions(o.reactions)||o.totalPriceRon!==undefined&&(typeof o.totalPriceRon!=='number'||!Number.isFinite(o.totalPriceRon)||o.totalPriceRon<0)) return invalid();
  }
  return value as OutingPlan[];
}
export function parseTransfers(value: unknown): TicketTransfer[] {
  if (!Array.isArray(value)) return invalid();
  for (const t of value) if (!record(t) || ![t.id,t.ticketId,t.eventId,t.senderId].every(isOutingId) ||
    t.recipientId !== '' && !isOutingId(t.recipientId) || typeof t.eventTitle !== 'string' || typeof t.senderName !== 'string' || typeof t.recipientName !== 'string' || !date(t.expiresAt) ||
    !['pending','accepted','declined','cancelled','expired'].includes(String(t.status))) return invalid();
  return value as TicketTransfer[];
}
export function planVoteCount(plan: OutingPlan, eventId: string): number {
  const reactions=plan.options.find(option=>option.eventId===eventId)?.reactions;
  return plan.members.filter(m => m.status === 'accepted' && (reactions?reactions.some(r=>r.userId===m.userId&&r.answer==='yes'):m.voteEventId===eventId)).length;
}
const planningClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Bucharest',hour:'2-digit',hourCycle:'h23'});
export function planningToday(now=new Date()) {
  const day=productToday(now),hour=Number(planningClock.format(now));
  return hour<6?shiftCalendarDay(day,-1):day;
}
export function planningBoundary(day:string) {
  // Six o'clock is outside the Romanian DST transition. Determine the offset at noon.
  const probe=new Date(day+'T12:00:00Z');
  const hour=Number(planningClock.format(probe));
  const offset=hour-12;
  return new Date(Date.parse(day+'T06:00:00Z')-offset*3600000).toISOString();
}
export function validPlanningDate(value: string, now=new Date()): boolean {
  const today=planningToday(now);
  return validCalendarDay(value)&&value>=today&&value<=shiftCalendarDay(today,365);
}
export function canCreatePlan(title:string,day:string,city:string,friends:readonly string[],now=new Date()):boolean {
  return !!title.trim()&&Array.from(title.trim()).length<=80&&validPlanningDate(day,now)&&eventCities.includes(city)&&
    friends.length>=1&&friends.length<=7&&new Set(friends).size===friends.length&&friends.every(isOutingId);
}
export function validEventProgram(value: unknown): value is EventProgram {
  if (!record(value) || !Array.isArray(value.sessions) || value.sessions.length > 128) return false;
  if (value.mode === 'single') return value.sessions.length === 0;
  if (value.mode !== 'continuous' && value.mode !== 'daily' || !value.sessions.length) return false;
  const seen = new Set<string>();
  return value.sessions.every(session => {
    if (!record(session) || !isOutingId(session.id) || seen.has(session.id) || !validCalendarDay(session.date) ||
      !date(session.startTime) || !date(session.endTime) || session.cancelled !== undefined && typeof session.cancelled !== 'boolean') return false;
    seen.add(session.id);
    const start = new Date(String(session.startTime)), end = Date.parse(String(session.endTime));
    if (session.lastEntryAt !== undefined && !date(session.lastEntryAt)) return false;
    const cutoff = session.lastEntryAt === undefined ? end : Date.parse(String(session.lastEntryAt));
    return start.getTime() < cutoff && cutoff <= end &&
      (session.date === planningToday(start) || session.date === productToday(start));
  });
}

type Schedule = Pick<PlanEvent,'startTime'|'endTime'|'program'|'checkProgram'>;
function scheduledSessions(event: Schedule): PlanningSession[] {
  const { startTime, endTime, program } = event;
  if (event.checkProgram || !date(startTime) || !date(endTime) || Date.parse(endTime) <= Date.parse(startTime)) return [];
  if (program !== undefined && !validEventProgram(program)) return [];
  if (!program || program.mode === 'single') return [{date:planningToday(new Date(startTime)), startTime, endTime}];
  return program.sessions.filter(session => !session.cancelled && Date.parse(session.startTime) >= Date.parse(startTime)
    && Date.parse(session.endTime) <= Date.parse(endTime)).sort((a,b) => Date.parse(a.startTime) - Date.parse(b.startTime));
}

/** Entry closing, ticket sales and an edition still being live are independent. */
export function planningSessions(event: Schedule, day?: string, now = new Date()): PlanningSession[] {
  const first=planningToday(now),last=shiftCalendarDay(first,365);
  return scheduledSessions(event).filter(session => (!day || session.date === day) &&
    Date.parse(session.endTime) > now.getTime() && (session.date>=first && session.date<=last || Date.parse(session.startTime) <= now.getTime()));
}
/** A selected row must still refer to the same entry window at submit time. */
export function validPickedEvent(event:PickedEvent, day?:string, city?:string, now=new Date()) {
  if (!day || event.outingDate !== day || !isOutingId(event.id) || !canonicalPlanningCity(city) ||
      planningCityKey(event.city)!==planningCityKey(city)) return false;
  return planningSessions(event,day,now).some(s=>s.id===event.sessionId && s.startTime===event.sessionStartTime && !sessionEntryClosed(s,now));
}
export function sessionEntryClosed(session: PlanningSession, now = new Date()) {
  return Date.parse(session.lastEntryAt ?? session.endTime) <= now.getTime();
}
export function matchesPlanningContext(event:PlanEvent,context:{outingDate?:string;city?:string;sessionId?:string}) {
  return !!context.outingDate && !!planningCityKey(context.city) && planningCityKey(event.city) === planningCityKey(context.city)
    && scheduledSessions(event).some(s => s.date === context.outingDate && (!context.sessionId || s.id === context.sessionId));
}
export function planningCityKey(value?:string){return (value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase().replace(/\s+/g,' ')}
export function canonicalPlanningCity(value?:string){const key=planningCityKey(value);return eventCities.find(city=>planningCityKey(city)===key)}
export function eventPlanningContext(event: PlanEvent, now = new Date(), day?: string, sessionId?: string) {
  if (!isOutingId(event.id)) return undefined;
  const sessions = planningSessions(event, day, now).filter(s => !sessionEntryClosed(s, now) && (!sessionId || s.id === sessionId));
  const selected = sessions.length === 1 ? sessions[0] : undefined;
  const city = canonicalPlanningCity(event.city);
  return city && selected ? {outingDate: selected.date, city, ...(selected.id && {sessionId: selected.id})} : undefined;
}
export function parsePlanSourceEvent(value: unknown): PlanEvent {
  if (!record(value) || !isOutingId(value.id) || !['title','city','locationName'].every(key => typeof value[key] === 'string') ||
    !date(value.startTime) || !date(value.endTime) || value.status !== 'published') return invalid();
  if (value.program !== undefined && !validEventProgram(value.program) ||
    value.checkProgram !== undefined && typeof value.checkProgram !== 'boolean') return invalid();
  // Keep public planning fields only; do not retain a full event/account response.
  return {id: value.id, title: value.title as string, city: value.city as string, locationName: value.locationName as string, startTime: value.startTime as string, endTime: value.endTime as string,...(typeof value.bannerUrl==='string'?{bannerUrl:value.bannerUrl}:{}),
    ...(value.program && {program:value.program}), ...(value.checkProgram && {checkProgram:true})};
}
export function eventPlanDraft(event: PlanEvent, title: string, friendIds: string[], now = new Date()): Omit<PlanDraft, 'requestId'> | undefined {
  const context = eventPlanningContext(event, now);
  return context && canCreatePlan(title, context.outingDate, context.city, friendIds, now) ? {...context, title: title.trim(), friendIds, eventIds: [event.id],confirmEvent:true} : undefined;
}
export function matchingOutingPlans(plans: readonly OutingPlan[], event: PlanEvent) {
  return plans.filter(plan => plan.status === 'accepted' && !plan.chosenEventId &&
    (plan.options.length < 8 || plan.options.some(option => option.eventId === event.id)) && matchesPlanningContext(event, plan));
}
export function canOfferTransfer(ticket: {isValidated: boolean; startTime: string; endTime: string; sessionIds?:string[]; transferDeadline?:string; admissionBlocked?:boolean}, now = Date.now()): boolean {
  const deadline = ticket.transferDeadline ?? (ticket.sessionIds ? undefined : ticket.startTime);
  return !ticket.admissionBlocked && !ticket.isValidated && !!deadline && Date.parse(deadline) > now && Date.parse(ticket.endTime) > now;
}
export function outingFailure(cause: unknown): string {
  const value = cause as {code?: string; message?: string; status?: number};
  if (value?.status === 401 || value?.status === 403) return 'outings.sessionEnded';
  const code = `${value?.code ?? ''} ${value?.message ?? ''}`;
  for (const [code,key] of Object.entries({VOTING_CLOSED:'closed',INVALID_DEADLINE:'invalidDeadline',DATE_DECIDED:'dateLocked',PLAN_CHANGED:'stale',INVALID_BUDGET:'invalidBudget',INVALID_MEETING:'invalidMeeting'})) if(`${value?.code??''} ${value?.message??''}`.includes(code))return 'outings.plan.'+key;
  for (const key of ['TRANSFER_WINDOW_CLOSED','TRANSFER_PENDING','TRANSFER_CLOSED','TICKET_NOT_TRANSFERABLE','RECIPIENT_UNAVAILABLE','REQUEST_REUSED','EVENT_UNAVAILABLE','PLAN_DECIDED','INVITATION_CLOSED','FRIEND_UNAVAILABLE','INVALID_PLAN_CONTEXT','PROPOSAL_LIMIT']) {
    if (code.includes(key)) return 'outings.errors.' + key;
  }
  return 'outings.failed';
}

/** Account-scoped, request-injected coordinator. Platform hooks own visibility. */
export class OutingsStore {
  private state: OutingsState = {plans:[],transfers:[],events:[],friends:[],friendsError:null,catalogPending:false,moreEvents:false,pending:true,refreshing:false,working:false,error:null,notice:null,sourceEvent:null,sourcePending:false,sourceError:null};
  private listeners = new Set<() => void>();
  private read?: AbortController;
  private write?: AbortController;
  private catalog?: AbortController;
  private source?: AbortController;
  private disposed = false;
  private revision = 0;
  private keys = new Map<string,string>();
  constructor(private request: OutingsRequest, private current: () => boolean, private newId: () => string, private scope:'plans'|'transfers'|'all'='all') {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {this.listeners.add(listener);return () => {this.listeners.delete(listener);};};
  private publish(patch: Partial<OutingsState>) { if(this.disposed || !this.current())return;this.state={...this.state,...patch};this.listeners.forEach(fn=>fn()); }
  private active = () => !this.disposed && this.current();
  activate() {this.disposed=false;this.publish({working:false,refreshing:false,catalogPending:false});}
  async loadSourceEvent(id: string) {
    if (!this.active() || !isOutingId(id)) return;
    this.source?.abort(); const request = this.source = new AbortController();
    this.publish({sourceEvent:null, sourcePending:true, sourceError:null});
    try {
      const event = parsePlanSourceEvent(await this.request<unknown>('/events/' + id, 'GET', undefined, request.signal));
      if (!this.active() || request.signal.aborted || this.source !== request) return;
      if (event.id !== id || !canonicalPlanningCity(event.city) || !planningSessions(event).length) { this.publish({sourceError:'outings.eventStart.unavailable'}); return; }
      this.publish({sourceEvent:event});
    } catch { if (this.active() && !request.signal.aborted && this.source === request) this.publish({sourceError:'outings.eventStart.loadFailed'}); }
    finally { if (this.source === request) { this.source = undefined; this.publish({sourcePending:false}); } }
  }
  async loadFriends() {
    if (!this.active()) return;
    this.catalog?.abort(); const request = this.catalog = new AbortController(); this.publish({catalogPending:true,friendsError:null});
    try {
      const friends = await this.request<unknown>('/friends','GET',undefined,request.signal);
      if (!this.active() || request.signal.aborted || this.catalog !== request) return;
      if (!Array.isArray(friends)) return invalid();
      this.publish({friends:friends.filter((friend):friend is PlanFriend => record(friend) && isOutingId(friend.id) && typeof friend.username === 'string')});
    } catch(cause) { if (this.active() && !request.signal.aborted && this.catalog === request) this.publish({friendsError:outingFailure(cause)}); }
    finally { if (this.catalog === request) { this.catalog=undefined; this.publish({catalogPending:false}); } }
  }
  async searchEvents(query='',page=1,context?:{outingDate?:string;city?:string}) {
    if(!this.active())return;
    this.catalog?.abort();const request=this.catalog=new AbortController();this.publish({catalogPending:true});
    const params=new URLSearchParams({q:query.trim().slice(0,120),page:String(page)});
    if(context?.city)params.set('city',context.city);
    if(context?.outingDate&&validCalendarDay(context.outingDate)){
      params.set('nightDate', context.outingDate);
    }
    try {
      const [events,friends]=await Promise.all([
        this.request<unknown>('/events?'+params.toString(),'GET',undefined,request.signal),
        this.request<unknown>('/friends','GET',undefined,request.signal),
      ]);
      if(!this.active()||request.signal.aborted)return;
      if(!Array.isArray(events)||!Array.isArray(friends))return invalid();
      const options=events.filter((e):e is PlanEvent => record(e)&&isOutingId(e.id)&&typeof e.title==='string'&&typeof e.locationName==='string'&&typeof e.city==='string'&&date(e.startTime)&&date(e.endTime)&&Date.parse(e.endTime as string)>Date.now());
      const people=friends.filter((f):f is PlanFriend=>record(f)&&isOutingId(f.id)&&typeof f.username==='string');
      this.publish({events:page===1?options:[...new Map([...this.state.events,...options].map(e=>[e.id,e])).values()],friends:people,moreEvents:events.length>0});
    }catch(cause){if(this.active()&&!request.signal.aborted)this.publish({error:outingFailure(cause)});}
    finally{if(this.catalog===request){this.catalog=undefined;this.publish({catalogPending:false});}}
  }
  async load(quiet=false): Promise<void> {
    if (!this.active() || this.read) return;
    const request = this.read = new AbortController(), version=this.revision;
    if(!quiet)this.publish({refreshing:true});
    try {
      const [plans,transfers]=await Promise.all([
        this.scope==='transfers'?Promise.resolve(this.state.plans):this.request<unknown>('/outings/plans','GET',undefined,request.signal),
        this.scope==='plans'?Promise.resolve(this.state.transfers):this.request<unknown>('/outings/transfers','GET',undefined,request.signal),
      ]);
      if(this.active() && version===this.revision && !request.signal.aborted)this.publish({plans:parsePlans(plans),transfers:parseTransfers(transfers),error:null,pending:false});
    } catch(cause) {if(this.active()&&!request.signal.aborted&&version===this.revision)this.publish({error:outingFailure(cause),pending:false});}
    finally {if(this.read===request){this.read=undefined;this.publish({refreshing:false});}}
  }
  /** Stable across an uncertain retry; changing the draft creates a different key. */
  requestId(kind: string, payload: unknown): string {
    const fingerprint=kind+':'+JSON.stringify(payload);let id=this.keys.get(fingerprint);
    if(!id){id=this.newId();this.keys.set(fingerprint,id);}return id;
  }
  createPlan(draft: Omit<PlanDraft,'requestId'>) {
    const days=draft.candidateDates??[draft.outingDate??''];
    if(days.length<1||days.length>3||new Set(days).size!==days.length||!days.every(day=>canCreatePlan(draft.title,day,draft.city,draft.friendIds)))return Promise.resolve(undefined);
    return this.mutate<OutingPlan>('/outings/plans',{...draft,requestId:this.requestId('plan',draft)});
  }
  propose(id:string,eventId:string) {return isOutingId(id)&&isOutingId(eventId)?this.mutate('/outings/plans/'+id+'/proposals',{eventId}):Promise.resolve(undefined);}
  async loadPlan(id:string) {
    if(!this.active()||!isOutingId(id)||this.write)return;
    const version=this.revision;
    try {
      const result=await this.request<unknown>('/outings/plans/'+id,'GET');
      if(this.active()&&version===this.revision){const [plan]=parsePlans([result]);this.publish({plans:[plan!,...this.state.plans.filter(p=>p.id!==id)]});}
    }catch(cause){if(this.active()&&version===this.revision)this.publish({error:outingFailure(cause)});}
  }
  respondPlan(id:string,status:'accepted'|'declined') {return isOutingId(id)?this.mutate('/outings/plans/'+id+'/respond',{status}):Promise.resolve(undefined);}
  vote(id:string,eventId:string,answer?:'yes'|'maybe'|'no') {return isOutingId(id)&&isOutingId(eventId)?this.mutate('/outings/plans/'+id+'/vote',{eventId,answer}):Promise.resolve(undefined);}
  updatePlan(id:string,action:'availability'|'date'|'preferences'|'deadline'|'reopen'|'meeting'|'arrival'|'ticket-status',body:unknown) {return isOutingId(id)?this.mutate('/outings/plans/'+id+'/'+action,body):Promise.resolve(undefined);}
  watchPlan(id:string) {
    const request=new AbortController();let stopped=false;
    const run=async()=>{while(!stopped&&this.active()){
      const revision=this.state.plans.find(plan=>plan.id===id)?.revision??0;
      try{const change=await this.request<{changed:boolean}>('/outings/plans/'+id+'/changes?revision='+revision,'GET',undefined,request.signal);
        if(!record(change)||typeof change.changed!=='boolean')invalid();
        if(stopped||request.signal.aborted)return;
        // Refresh ticket/price data on timeout too; financial changes are independent of the group vote.
        if(change.changed||!this.write)await this.loadPlan(id);
      }catch{if(stopped||request.signal.aborted)return;await new Promise<void>(resolve=>setTimeout(resolve,5000));}
    }};
    void run();return()=>{stopped=true;request.abort();};
  }
  choose(id:string,eventId:string) {return isOutingId(id)&&isOutingId(eventId)?this.mutate('/outings/plans/'+id+'/choose',{eventId}):Promise.resolve(undefined);}
  createTransfer(ticketId:string,recipientEmail:string) {
    if(!isOutingId(ticketId))return Promise.resolve(undefined);
    const draft={ticketId,recipientEmail:recipientEmail.trim().toLowerCase()};
    return this.mutate<TicketTransfer>('/outings/transfers',{...draft,requestId:this.requestId('transfer',draft)});
  }
  respondTransfer(id:string,status:'accepted'|'declined'|'cancelled') {return isOutingId(id)?this.mutate('/outings/transfers/'+id+'/respond',{status}):Promise.resolve(undefined);}
  async mutate<T>(path: string, body: unknown): Promise<T | undefined> {
    if(!this.active()||this.write)return undefined;
    this.read?.abort();this.read=undefined;this.revision++;
    const request=this.write=new AbortController();this.publish({working:true,error:null,notice:null,refreshing:false});
    try {
      const value=await this.request<T>(path,'POST',body,request.signal);
      if(!this.active()||request.signal.aborted)return undefined;
      this.publish({notice:'outings.saved'});
      await this.load(true);
      return this.active()?value:undefined;
    } catch(cause){if(this.active()&&!request.signal.aborted)this.publish({error:outingFailure(cause)});return undefined;}
    finally{if(this.write===request){this.write=undefined;this.publish({working:false});}}
  }
  dispose() {this.disposed=true;this.revision++;this.read?.abort();this.write?.abort();this.catalog?.abort();this.source?.abort();this.read=undefined;this.write=undefined;this.catalog=undefined;this.source=undefined;this.keys.clear();this.listeners.clear();}
}
