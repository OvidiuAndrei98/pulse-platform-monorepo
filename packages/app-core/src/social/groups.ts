import type {components} from '@packages/api-client/schema';
import {parseFriendsOutingPage,type FriendsOuting} from './friendsOutings';
import {validCalendarDay} from '../events/discoveryFilters';
import {validEventProgram,canonicalPlanningCity,planningCityKey,isOutingId,parsePlans,type OutingsRequest,type OutingPlan,type PlanFriend,type PlanEvent} from '../outings/model';
import {OutingClock,admissionOpen,endsAt,nextPlan} from '../outings/timeline';
export type FriendGroup=components['schemas']['FriendGroup'];
export type GroupMessage=components['schemas']['FriendGroupMessage'];
export type SharedEvent=components['schemas']['SharedGroupEvent'];
export type GroupAction=components['schemas']['FriendGroupAction'];
export type GroupOutingDraft=Omit<components['schemas']['CreateGroupOuting'],'requestId'>;
export type OutingContextDraft=components['schemas']['UpdateOutingContext'];
export type OutingContextImpact=components['schemas']['OutingContextImpact'];
export type GroupActionOptions={feedback?:'inline'};
export class GroupActionError extends Error{
 constructor(readonly key:string){super(key);this.name='GroupActionError'}
}
export const GROUP_MEMBER_LIMIT=8;
export function groupMembershipCounts(group:FriendGroup){return {accepted:group.members.filter(m=>m.status==='accepted').length,pending:group.members.filter(m=>m.status==='pending').length}}
export function findMatchingFriendGroup(groups:readonly FriendGroup[],actor:string|undefined,friendIds:readonly string[]){
 return matchingFriendGroups(groups,actor,friendIds)[0];
}
export function matchingFriendGroups(groups:readonly FriendGroup[],actor:string|undefined,friendIds:readonly string[]){
 if(!isOutingId(actor)||!friendIds.length||!friendIds.every(isOutingId))return [];
 const actorKey=actor.toLowerCase(),friends=friendIds.map(id=>id.toLowerCase());if(friends.includes(actorKey)||new Set(friends).size!==friends.length)return [];
 const intended=new Set([actorKey,...friends]);
 return orderGroups([...groups]).filter(group=>{const roster=group.members.filter(m=>m.status==='accepted'||m.status==='pending'),identities=roster.map(m=>m.userId.toLowerCase());return group.status==='accepted'&&roster.some(m=>m.userId.toLowerCase()===actorKey&&m.status==='accepted')&&roster.length===intended.size&&new Set(identities).size===roster.length&&identities.every(id=>intended.has(id))})
  .sort((a,b)=>Number(groupMembershipCounts(a).pending>0)-Number(groupMembershipCounts(b).pending>0));
}
export function groupChatMenu(group:FriendGroup,menu:'add'|'more',busy=false){
 if(group.status!=='accepted')return [];
 return menu==='add'?[
  {id:'event',key:'groups.share',testID:'group-open-events',disabled:false},
  {id:'night',key:'groups.newOutingAction',testID:'group-open-night',disabled:false}
 ] as const:[
  {id:'members',key:'groups.groupDetails',testID:'group-menu-members',disabled:false},
  {id:'outings',key:'groups.outings',testID:'group-menu-outings',disabled:false},
  {id:'mute',key:group.muted?'groups.enableAlerts':'groups.mute',testID:'group-menu-mute',disabled:busy}
 ] as const;
}

export function groupCatalogKey(query='',context?:{date?:string;city?:string}){return JSON.stringify([query.trim(),context?.date??'',planningCityKey(context?.city)])}
export function groupTicketAvailability(option?: Pick<OutingPlan['options'][number], 'available'|'ticketAvailability'>) {
 const status = option?.ticketAvailability;
 if (!status || (!option.available && (status === 'on_sale' || status === 'external'))) return 'unavailable';
 return status;
}
export function groupTicketLabel(state?:string){return ({unknown:'groups.ticket_unknown',none:'groups.ticket_none',processing:'groups.ticket_processing',offered:'groups.ticket_offered',valid:'groups.ticket_valid',used:'groups.ticket_used',expired:'groups.ticket_expired'} as Record<string,string>)[state??'unknown']??'groups.ticket_unknown'}
/** Private hint only. An overlapping outing never changes attendance or checkout. */
function hasScheduleConflict(plan:OutingPlan,actor:string|undefined,groups:readonly FriendGroup[],now:number){
 if(!actor)return false;
 const interval=(p:OutingPlan)=>{
  if(p.status!=='accepted'||!p.chosenEventId||p.destinationInvalid||p.lifecycle==='completed'||p.lifecycle==='cancelled')return;
  const event=p.options.find(o=>o.eventId===p.chosenEventId&&o.sessionId===p.sessionId);
  if(!event?.startTime||!event.endTime||event.eventStatus==='cancelled'||event.eventStatus==='postponed')return;
  const start=Date.parse(event.startTime),end=Date.parse(event.endTime);
  return start<end&&end>now?{start,end}:undefined;
 };
 const current=interval(plan);
 if(!current||!plan.members.some(m=>m.userId===actor&&m.status==='accepted'&&m.attendance!=='no'))return false;
 return groups.some(group=>group.status==='accepted'&&group.outings.some(other=>{
  if(other.id===plan.id||other.chosenEventId===plan.chosenEventId&&other.sessionId===plan.sessionId)return false;
  if(!other.members.some(m=>m.userId===actor&&m.status==='accepted'&&m.attendance==='yes'))return false;
  const confirmed=interval(other);
  return !!confirmed&&confirmed.start<current.end&&current.start<confirmed.end;
 }));
}

export function groupTicketReadiness(plan:OutingPlan,actor?:string,load:'ready'|'loading'|'error'='ready',groups:readonly FriendGroup[]=[],now=Date.now()){
 const accepted=plan.members.filter(m=>m.status==='accepted'),coming=accepted.filter(m=>m.attendance==='yes');
 const usable=(m:OutingPlan['members'][number])=>m.ticketState==='valid'||m.ticketState==='used'&&(!plan.sessionId||!!m.hasEntered)||m.ticketState===undefined&&m.hasTicket===true;
 const unknown=coming.filter(m=>m.ticketState==='unknown'||m.ticketState===undefined&&m.hasTicket!==true).length;
 const ready=coming.filter(usable).length,confirmed=coming.length;
 // Aggregate failure must not manufacture a zero or hide an independently known
 // personal ticket. The count is complete only when every attendee is checked.
 const complete=load==='ready'&&!!plan.chosenEventId&&unknown===0;
 const summaryKey=load==='loading'?'groups.readinessChecking':load==='error'?'groups.readinessUnavailable':!plan.chosenEventId?'groups.comingCount':!complete?'groups.readinessPartial':'groups.summary';
 return {scheduleConflict:plan.hasConflict??(groups.length>0&&hasScheduleConflict(plan,actor,groups,now)),confirmed,ready,unknown,complete,summaryKey,values:{confirmed,ready,count:confirmed},allConfirmedReady:complete&&confirmed>0&&ready===confirmed&&plan.lifecycle==='event_selected'&&admissionOpen(plan,now),ownTicketUsable:admissionOpen(plan,now)&&accepted.some(m=>m.userId===actor&&usable(m))};
}
export function groupReadinessLabel(plan:OutingPlan,actor?:string){
 if(!plan.allConfirmedReady)return 'groups.summary';
 if(plan.confirmedCount===1)return plan.members.some(m=>m.userId===actor&&m.status==='accepted'&&m.attendance==='yes')?'groups.readyForYou':'groups.readyForOne';
 return 'groups.ready';
}
function mergeOutings(fresh:readonly OutingPlan[],previous:readonly OutingPlan[]){const plans=new Map(previous.map(p=>[p.id,p]));for(const plan of fresh){const old=plans.get(plan.id);if(!old||(plan.revision??0)>=(old.revision??0))plans.set(plan.id,plan)}return [...plans.values()].sort((a,b)=>(Date.parse(b.createdAt??'')||0)-(Date.parse(a.createdAt??'')||0))}
function activityFraction(value:string){return Number((value.match(/\.(\d+)/)?.[1]??'').slice(3).padEnd(6,'0'))}
function orderGroups(groups:FriendGroup[]){return groups.every(g=>Number.isFinite(Date.parse(g.activityAt??'')))?groups.slice().sort((a,b)=>Date.parse(b.activityAt!)-Date.parse(a.activityAt!)||activityFraction(b.activityAt!)-activityFraction(a.activityAt!)||a.id.localeCompare(b.id)):groups}
export type GroupLoadStatus='idle'|'loading'|'success'|'error';
type FriendsSummary = {alerts?:components["schemas"]["FriendsOutingAlert"][];nextTransitionAt?:string;snapshotVersion?:string;items:FriendsOuting[]; loaded:boolean; error:boolean; hasMore:boolean; loadingMore:boolean};
const emptyFriendsSummary:FriendsSummary={items:[],loaded:false,error:false,hasMore:false,loadingMore:false};
export type GroupsState={readErrors:Record<string,string|undefined>;errorGroupId?:string;sendErrorGroupId?:string;hasLoadedList:boolean;groupsHasMore?:boolean;groupsLoadingMore?:boolean;listError:string|null;groups:FriendGroup[];messages:Record<string,GroupMessage[]>;messageErrors:Record<string,{key:string;older:boolean}|undefined>;more:Record<string,boolean>;eventDrafts:Record<string,string>;drafts:Record<string,string>;collection:Record<string,GroupMessage[]>;collectionMore:Record<string,boolean>;historyMore:Record<string,boolean>;collectionStatus:Record<string,GroupLoadStatus>;collectionError:Record<string,string|null>;historyStatus:Record<string,GroupLoadStatus>;historyError:Record<string,string|null>;friends:PlanFriend[];friendsLoading:boolean;friendsError:string|null;events:PlanEvent[];catalogKey:string;catalogStatus:'idle'|'loading'|'success'|'error';catalogError:string|null;catalogLoading:boolean;catalogMore:boolean;contextImpact:OutingContextImpact|null;contextConflict:string|null;contextError:string|null;loading:boolean;busy:boolean;error:string|null;sendError:string|null;revoked:string[]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function bad():never{throw Error('INVALID_RESPONSE');}
export function parseGroups(value:unknown):FriendGroup[]{
 if(!Array.isArray(value)||value.length>100)bad();
 for(const g of value){if(!object(g)||!isOutingId(g.id)||!isOutingId(g.ownerId)||typeof g.name!=='string'||!['accepted','pending'].includes(String(g.status))||!Number.isSafeInteger(g.revision)||!Number.isSafeInteger(g.lastSeq)||!Number.isSafeInteger(g.unread)||!Array.isArray(g.members)||g.members.length>GROUP_MEMBER_LIMIT)bad();
  for(const m of g.members)if(!object(m)||!isOutingId(m.userId)||typeof m.username!=='string'||!['pending','accepted'].includes(String(m.status)))bad();
  parsePlans(g.outings);
  if(g.primaryOuting!==undefined){
   const [primary]=parsePlans([g.primaryOuting]);
   if(!primary||g.status!=='accepted'||primary.status!=='accepted'||primary.groupId!==g.id||
      primary.membershipId&&primary.membershipId!==g.membershipId)bad();
  }
  if(g.activityAt!==undefined&&(typeof g.activityAt!=='string'||!Number.isFinite(Date.parse(g.activityAt))))bad();
  if(g.preview!==undefined&&typeof g.preview!=='string'||g.previewKind!==undefined&&!['text','event','outing'].includes(String(g.previewKind))||g.previewAuthor!==undefined&&typeof g.previewAuthor!=='string'||g.previewDate!==undefined&&!validCalendarDay(g.previewDate))bad();
  if(g.previewUpdated!==undefined&&(typeof g.previewUpdated!=='boolean'||g.previewUpdated&&g.previewKind!=='outing'))bad();
  if(g.status==='pending'&&((g.outings as unknown[]).length||g.preview||g.previewKind||g.previewAuthor||g.previewDate||g.previewUpdated||g.unread))bad();
 }
 return value as FriendGroup[];
}
export function parseMessages(value:unknown){
 if(!object(value)||!Array.isArray(value.items)||value.items.length>50||typeof value.hasMore!=='boolean')bad();
 if(value.references!==undefined&&(!Array.isArray(value.references)||value.references.length>250))bad();
 function parseMessage(m:unknown):GroupMessage{
  if(!object(m)||!isOutingId(m.id)||!isOutingId(m.requestId)||!isOutingId(m.senderId)||!Number.isSafeInteger(m.seq)||typeof m.content!=='string'||!['text','event','outing'].includes(String(m.kind))||!Number.isFinite(Date.parse(String(m.createdAt))))bad();
  if(object(m.event)&&m.event.program!==undefined&&!validEventProgram(m.event.program))bad();
  if(m.referenceMessageId!==undefined&&(!isOutingId(m.referenceMessageId)||!isOutingId(m.outingId)))bad();
  if(m.outingContext!==undefined){const c=m.outingContext;
   if(!['outing','event'].includes(String(m.kind))||!isOutingId(m.outingId)||!object(c))bad();
   // Old API versions encoded a reference-only pin as the zero-valued Go
   // snapshot. The message still has a real identity, but no historical state.
   if(c.decisionRound===0&&c.title===''&&c.city===''&&c.candidateDates===null&&c.outingDate===undefined&&c.chosenEventId===undefined){
    const restored={...m};delete restored.outingContext;return restored as GroupMessage;
   }
   if(!Number.isSafeInteger(c.decisionRound)||Number(c.decisionRound)<1||typeof c.title!=='string'||typeof c.city!=='string'||!Array.isArray(c.candidateDates)||c.candidateDates.length>3||!c.candidateDates.every(validCalendarDay)||new Set(c.candidateDates).size!==c.candidateDates.length||c.outingDate!==undefined&&!validCalendarDay(c.outingDate)||c.chosenEventId!==undefined&&!isOutingId(c.chosenEventId))bad();
  }
  return m as GroupMessage;
 }
 const page=value as components['schemas']['GroupMessages'];
 return {...page,items:page.items.map(parseMessage),...(page.references&&{references:page.references.map(parseMessage)})};
}
export function preferredGroupOuting(plans:readonly OutingPlan[],now=Date.now()){
 return nextPlan(plans,now);
}
// Detail reads can finish after Back. Only their originating route owns the feedback.
export function groupViewFeedback(state:GroupsState,groupId?:string,planId?:string){
 const actionError=state.errorGroupId===groupId?state.error:null;
 const detail=groupId?state.readErrors[groupId]:undefined;
 const outing=groupId&&planId?state.readErrors[groupId+'/'+planId]:undefined;
 const readError=detail??outing??null;
 const sendFailure=state.sendError&&(state.errorGroupId===state.sendErrorGroupId?state.error??state.sendError:state.sendError);
 return {actionError,readError,error:actionError??readError,sendFailure,sendError:groupId&&state.sendErrorGroupId===groupId?state.sendError:null};
}
function groupErrorCode(cause:unknown){const e=(cause??{}) as {code?:string;title?:string;data?:{code?:string;error?:string}};return e.code??e.data?.code??e.data?.error??e.title}
export function groupFailure(cause:unknown){
 const e=(cause??{}) as {status?:number};const code=groupErrorCode(cause);
 if(e.status===401)return 'groups.sessionEnded';if(code==='OUTING_EDIT_FORBIDDEN'||code==='OUTING_COMPLETED')return 'groups.'+code;
 if(code==='GROUP_ACCESS_LOST')return 'groups.accessLost';if(code==='GROUP_ADMIN_REQUIRED')return 'groups.groupOwnerOnly';
 if(code==='OUTING_LOCKED')return 'groups.planLocked';
 if(code==='SESSION_EXISTS')return 'groups.sessionExists';
 if(code==='PLAN_DECIDED'||code==='VOTING_CLOSED')return 'groups.decisionClosed';
 if(code==='PLAN_NOT_DECIDED'||code==='DATE_DECIDED')return 'groups.responseContextChanged';
 if(code==='This endpoint is not available in the preview proxy.'||code==='Method not allowed for this preview endpoint.')return 'groups.operationUnavailable';
 const codes=['FRIEND_UNAVAILABLE','GROUP_FULL','TRANSFER_ADMIN_FIRST','REQUEST_REUSED','OUTING_EXISTS','EVENT_UNAVAILABLE','PLAN_CHANGED','INVALID_PLAN_CONTEXT','PROPOSAL_LIMIT','OUTING_COMPLETED','OUTING_EDIT_FORBIDDEN'];
 if(codes.includes(code??''))return 'groups.errors.'+code;
 if(e.status===404||e.status===405||e.status===410)return 'groups.operationUnavailable';
 if(e.status===403)return 'groups.actionForbidden';
 return 'groups.failed';
}
export function membershipScope(group:FriendGroup){
 return JSON.stringify([group.id,group.status,group.membershipId,group.joinedAt,group.visibleAfterSeq]);
}

export class GroupsStore{
 private proposing=new Map<string,Promise<OutingPlan|undefined>>();
 private isolated=new Map<string,{scope:string;draft?:string;event?:string}>();
 private optimistic=new Map<string,{scope:string;round?:number;actor:string;answer:'yes'|'no'|'unanswered';owner:object}>();
 private published?:typeof this.state;
 previewAttendance(group:FriendGroup,plan:OutingPlan,actor:string,answer:'yes'|'no'|'unanswered'|undefined,owner:object){
  if(!this.active())return;
  if(answer)this.optimistic.set(plan.id,{scope:membershipScope(group),round:plan.decisionRound,actor,answer,owner});
  else if(this.optimistic.get(plan.id)?.owner===owner)this.optimistic.delete(plan.id);
  else return;
  this.published=undefined;this.listeners.forEach(fn=>fn());
 }
 private project(){
  if(!this.optimistic.size)return this.state;
  const groups=this.state.groups.map(group=>({...group,outings:group.outings.map(plan=>{
   const pending=this.optimistic.get(plan.id);
   if(!pending||pending.scope!==membershipScope(group)||plan.decisionRound!==pending.round||plan.destinationInvalid)return plan;
   const members=plan.members.map(m=>m.userId===pending.actor&&m.status==='accepted'?{...m,attendance:pending.answer}:m);
   const coming=members.filter(m=>m.status==='accepted'&&m.attendance==='yes');
   const readyCount=plan.lifecycle==='event_selected'?coming.filter(m=>m.hasEntered||m.ticketState==='valid'||m.ticketState==='used'&&!plan.sessionId||!m.ticketState&&m.hasTicket).length:0;
   return {...plan,members,confirmedCount:coming.length,readyCount,allConfirmedReady:readyCount>0&&readyCount===coming.length};
  })}));
  return {...this.state,groups};
 }
 async matches(actor:string,ids:string[]){
  if(!ids.length)return [];
  const found:FriendGroup[]=[];
  const base='/outings/groups?matchMembers='+encodeURIComponent([...ids].sort().join(','));
  let path=base;
  while(this.active()){
   const page=parseGroups(await this.call(path));
   if(!this.active())return [];
   found.push(...page);
   const last=page.at(-1);
   if(page.length<100||!last?.activityAt)break;
   const next=base+'&beforeActivity='+encodeURIComponent(last.activityAt)+'&beforeGroup='+encodeURIComponent(last.id);
   if(next===path)break;
   path=next;
  }
  return matchingFriendGroups([...new Map(found.map(g=>[g.id,g])).values()],actor,ids);
 }

 private friendsOutingPages=1;
 private friendsOutingRead?:Promise<void>;
 private visibleGroupPages=1;
 private state:GroupsState & {friendsSummary:FriendsSummary}={friendsSummary:emptyFriendsSummary,readErrors:{},hasLoadedList:false,listError:null,groups:[],messages:{},messageErrors:{},more:{},drafts:{},eventDrafts:{},collection:{},collectionMore:{},historyMore:{},collectionStatus:{},collectionError:{},historyStatus:{},historyError:{},friends:[],friendsLoading:false,friendsError:null,events:[],catalogKey:'',catalogStatus:'idle',catalogError:null,catalogLoading:false,catalogMore:false,contextImpact:null,contextConflict:null,contextError:null,loading:true,busy:false,error:null,sendError:null,revoked:[]};
 private listeners=new Set<()=>void>();private closed=false;private reads=new Set<string>();private refreshAgain=new Set<string>();private pending=new Set<AbortController>();private ids=new Map<string,string>();private version=0;private catalogSerial=0;private gaps=new Map<string,number>();private oldestMore=new Map<string,boolean>();private historyCursor=new Map<string,string>();
 private readTargets=new Map<string,number>();private readAcknowledged=new Map<string,number>();private contextSerial=0;
 private groupReads=new Map<string,{current:Promise<void>;next?:Promise<void>}>();
 private writeTail?:Promise<unknown>;
 private sending=new Set<string>();
 private collectionGaps=new Map<string,{before:number;after:number}[]>();private collectionOldestMore=new Map<string,boolean>();
 private historyGaps=new Map<string,{before:string;stop:string}[]>();private historyOldestMore=new Map<string,boolean>();
 private readonly clock:OutingClock;
 private planReads=new Map<string,number>();
 private readSerial=0;
 constructor(private request:OutingsRequest,private current:()=>boolean,private newId:()=>string,ticks?:()=>number){
  this.clock=new OutingClock(ticks);
 }
 now=()=>this.clock.now();
 nextTransition(groupId?:string,friends=false){
  const group=this.state.groups.find(g=>g.id===groupId),summary=this.state.friendsSummary;
  const times=[Date.parse(group?.nextTransitionAt??'')];
  for(const plan of group?.outings??[]){
   times.push(endsAt(plan),Date.parse(plan.decisionAt??''),Date.parse(plan.nextTransitionAt??''));
   for(const option of plan.options)times.push(Date.parse(option.startTime),Date.parse(option.endTime??''),Date.parse(option.lastEntryAt??''));
  }
  if(friends){
   times.push(Date.parse(summary.nextTransitionAt??''));
   for(const item of summary.items)times.push(Date.parse(item.endsAt),Date.parse(item.destination?.startTime??''),Date.parse(item.decisionAt??''),Date.parse(item.lastEntryAt??''));
  }
  const now=this.now();
  return Math.min(...times.filter(value=>value>now));
 }
 expireView(friends:boolean){
  if(!this.active())return;
  const {friendsSummary:summary,groups}=this.state;
  const now=this.now();
  const items=friends?summary.items.filter(item=>Date.parse(item.endsAt)>now):summary.items;
  this.set({groups:[...groups],...(friends?{friendsSummary:{...summary,items}}:{})});
 }
 subscribe=(fn:()=>void)=>{this.listeners.add(fn);return()=>{this.listeners.delete(fn)}};
 getSnapshot=()=>this.published??=this.project();
 private active(){return !this.closed&&this.current()}
 private set(patch:Partial<typeof this.state>){if(!this.active()||Object.entries(patch).every(([key,value])=>this.state[key as keyof typeof this.state]===value))return;this.state={...this.state,...patch};this.published=undefined;this.listeners.forEach(fn=>fn())}
 dispose(){this.closed=true;this.isolated.clear();this.optimistic.clear();this.published=undefined;for(const r of this.pending)r.abort();this.pending.clear();this.ids.clear();this.gaps.clear();this.oldestMore.clear();this.historyCursor.clear();this.collectionGaps.clear();this.collectionOldestMore.clear();this.historyGaps.clear();this.historyOldestMore.clear();this.readTargets.clear();this.readAcknowledged.clear();this.state={...this.state,friendsSummary:emptyFriendsSummary,readErrors:{},error:null,sendError:null,groups:[],messages:{},messageErrors:{},drafts:{},eventDrafts:{},collection:{},collectionStatus:{},collectionError:{},historyStatus:{},historyError:{},friends:[],events:[]};this.listeners.forEach(fn=>fn());this.listeners.clear()}
 private async call<T>(path:string,method:'GET'|'POST'='GET',body?:unknown){const controller=new AbortController();this.pending.add(controller);try{return await this.request<T>(path,method,body,controller.signal)}finally{this.pending.delete(controller)}}
 private key(kind:string,payload:unknown){const s=kind+JSON.stringify(payload);let id=this.ids.get(s);if(!id){id=this.newId();this.ids.set(s,id)}return id}
 draft(id:string,text:string){this.set({drafts:{...this.state.drafts,[id]:text}})}
 private revoke(id:string){
  this.isolated.delete(id);
  const eventDrafts={...this.state.eventDrafts};delete eventDrafts[id];
  for(const plan of this.state.groups.find(g=>g.id===id)?.outings??[])this.optimistic.delete(plan.id);
  this.version++;this.gaps.delete(id);this.oldestMore.delete(id);this.historyCursor.delete(id);this.readTargets.delete(id);this.readAcknowledged.delete(id);
  this.collectionGaps.delete(id);this.collectionOldestMore.delete(id);this.historyGaps.delete(id);this.historyOldestMore.delete(id);
  for(const key of this.ids.keys())if(key.startsWith('message:'+id)||key.startsWith('outing:'+id))this.ids.delete(key);
  const messages={...this.state.messages},drafts={...this.state.drafts},collection={...this.state.collection},more={...this.state.more},collectionMore={...this.state.collectionMore},historyMore={...this.state.historyMore},collectionStatus={...this.state.collectionStatus},collectionError={...this.state.collectionError},historyStatus={...this.state.historyStatus},historyError={...this.state.historyError};
  const messageErrors={...this.state.messageErrors};delete messageErrors[id];delete messages[id];delete drafts[id];delete collection[id];delete more[id];delete collectionMore[id];delete historyMore[id];
  delete collectionStatus[id];delete collectionError[id];delete historyStatus[id];delete historyError[id];
  const readErrors={...this.state.readErrors};
  for(const key of Object.keys(readErrors))if(key===id||key.startsWith(id+'/'))delete readErrors[key];
  if(this.state.friendsSummary.items.some(item=>item.groupId===id)||this.state.friendsSummary.alerts?.some(item=>item.groupId===id))this.set({friendsSummary:{...this.state.friendsSummary,alerts:this.state.friendsSummary.alerts?.filter(a=>a.groupId!==id),loaded:false,items:this.state.friendsSummary.items.filter(item=>item.groupId!==id)}});
  this.set({readErrors,eventDrafts,groups:this.state.groups.filter(g=>g.id!==id),messages,messageErrors,drafts,collection,more,collectionMore,historyMore,collectionStatus,collectionError,historyStatus,historyError,revoked:[...new Set([...this.state.revoked,id])]})
 }
 // A missing operation or a coordinator/admin refusal is not evidence that the
 // actor lost their group membership. Older APIs used the same NOT_FOUND for
 // all three cases; verify through the canonical read before purging history.
 private async resolveFailure(cause:unknown,id?:string,version=this.version):Promise<string|undefined>{
  if(!this.active()||version!==this.version)return;
  const error=groupFailure(cause),code=groupErrorCode(cause),status=(cause as {status?:number}).status;
  if(status===401){
   this.version++;
   for(const g of this.state.groups)this.revoke(g.id);
   this.set({friendsSummary:emptyFriendsSummary,hasLoadedList:false});
   return 'groups.sessionEnded';
  }
  if(!id)return error;
  if(code==='GROUP_ACCESS_LOST'){this.revoke(id);return 'groups.accessLost'}
  if(![403,404].includes(status??0)||!['groups.actionForbidden','groups.operationUnavailable'].includes(error))return error;
  if(code==='This endpoint is not available in the preview proxy.'||code==='Method not allowed for this preview endpoint.')return error;
  try{
   const fresh=parseGroups([await this.call('/outings/groups/'+id)])[0]!;
   if(!this.active()||version!==this.version)return;if(fresh.id!==id)bad();
   if(fresh.status==='pending'){
    this.revoke(id);this.set({groups:[...this.state.groups,fresh],revoked:this.state.revoked.filter(g=>g!==id)});
    return 'groups.invitationPending';
   }
   return status===404?'groups.operationUnavailable':error;
  }catch(check){
   if(!this.active()||version!==this.version)return;
   if(groupErrorCode(check)==='GROUP_ACCESS_LOST'){this.revoke(id);return 'groups.accessLost'}
   if((check as {status?:number}).status===401)return this.resolveFailure(check,id,version);
   if(![403,404].includes((check as {status?:number}).status??0))return error;
   try{
    const groups=parseGroups(await this.call('/outings/groups'));
    if(!this.active()||version!==this.version)return;
    const present=groups.find(g=>g.id===id);
    if(!present&&groups.length<100){this.revoke(id);return 'groups.accessLost'}
    if(present?.status==='pending'){this.revoke(id);this.set({groups:[...this.state.groups,present],revoked:this.state.revoked.filter(g=>g!==id)});return 'groups.invitationPending'}
   }catch{/* An unavailable verification endpoint cannot prove lost access. */}
   return error;
  }
 }
 load(id?:string):Promise<void>{
  if(!this.active())return Promise.resolve();
  const scope=id??'list',running=this.groupReads.get(scope);
  if(running){
   // A write may have committed after this GET started. Its caller must wait
   // for a fresh read before relinquishing the optimistic selection.
   return running.next??=running.current.then(()=>this.load(id));
  }
  const current=this.readGroup(id).finally(()=>this.groupReads.delete(scope));
  this.groupReads.set(scope,{current});
  return current;
 }
 async loadMoreGroups(){
  if(!this.state.groupsHasMore||this.state.groupsLoadingMore)return;
  this.visibleGroupPages++;
  this.set({groupsLoadingMore:true});
  try{await this.load()}finally{this.set({groupsLoadingMore:false})}
 }
 loadFriendsOutings(){
  if(!this.active())return Promise.resolve();
  if(this.friendsOutingRead)return this.friendsOutingRead;
  const version=this.version;
  const request=async()=>{
   try{
    const items=new Map<string,FriendsOuting>();let hasMore=false,offset=0;let snapshotVersion:string|undefined,nextTransitionAt:string|undefined,alerts:FriendsSummary["alerts"];
    for(let i=0;i<this.friendsOutingPages;i++){
     const page=parseFriendsOutingPage(await this.call('/outings/friends-summary'+(offset?'?offset='+offset:'')));
     if(!this.active()||version!==this.version)return;
     this.clock.sync(page.serverNow);
     if(i===0){alerts=page.alerts;snapshotVersion=page.snapshotVersion;nextTransitionAt=page.nextTransitionAt}
     else if(snapshotVersion!==page.snapshotVersion){
      // Never append an offset from another ordering. Keep the first page and
      // let the next refresh obtain a new coherent window.
      this.friendsOutingPages=1;
      hasMore=true;
      break;
     }
     for(const item of page.items)if(Date.parse(item.endsAt)>this.now())items.set(item.groupId+'/'+item.outingId,item);
     hasMore=page.hasMore;if(!hasMore)break;
     offset+=page.items.length;
    }
    const next=[...items.values()],current=this.state.friendsSummary;
    if(!current.loaded||current.error||JSON.stringify(alerts)!==JSON.stringify(current.alerts)||nextTransitionAt!==current.nextTransitionAt||snapshotVersion!==current.snapshotVersion||current.hasMore!==hasMore||JSON.stringify(next)!==JSON.stringify(current.items)){
     this.set({friendsSummary:{...current,items:next,hasMore,alerts,snapshotVersion,nextTransitionAt,loaded:true,error:false}});
    }
   }catch(error){
    if(!this.active()||version!==this.version)return;
    const status=(error as {status?:number}|null)?.status;
    const current=this.state.friendsSummary;
    if(status===401||status===403){
     if(status===401)await this.resolveFailure(error,undefined,version);
     this.set({friendsSummary:{...emptyFriendsSummary,error:true}});
    }
    else {
     const items=current.items.filter(item=>Date.parse(item.endsAt)>this.now()).map(item=>
      item.stage==='ongoing'?{...item,stage:'upcoming' as const,phase:undefined,stale:true}:item);
     this.set({friendsSummary:{...current,items,error:true}});
    }
   }
  };
  this.friendsOutingRead=request().finally(()=>{this.friendsOutingRead=undefined});
  return this.friendsOutingRead;
 }
 async loadMoreFriendsOutings(){
  if(!this.state.friendsSummary.hasMore||this.state.friendsSummary.loadingMore)return;
  this.set({friendsSummary:{...this.state.friendsSummary,loadingMore:true}});
  this.friendsOutingPages++;
  try{await this.friendsOutingRead;await this.loadFriendsOutings()}
  finally{this.set({friendsSummary:{...this.state.friendsSummary,loadingMore:false}})}
 }
 // Only bind the source after the server authorizes this exact night.
 proposeFriendsEvent(groupId:string,eventId:string,date?:string,sessionId?:string,sourceMessageId?:string){
  const member=this.state.groups.find(g=>g.id===groupId);
  const scope=JSON.stringify([groupId,member&&membershipScope(member),sourceMessageId,eventId,date,sessionId]);
  const pending=this.proposing.get(scope);
  if(pending)return pending;
  const work=this.saveProposal(groupId,eventId,date,sessionId,sourceMessageId).finally(()=>this.proposing.delete(scope));
  this.proposing.set(scope,work);
  return work;
 }
 private async saveProposal(groupId:string,eventId:string,date?:string,sessionId?:string,sourceMessageId?:string){
  const draft={eventId,...(sourceMessageId?{proposalOnly:true}:{}),...(date?{date}:{}),...(sessionId?{sessionId}:{}),...(sourceMessageId?{sourceMessageId}:{})};
  try{
   const plan=await this.createOuting(groupId,draft,{feedback:'inline'});
   if(!plan)return;
   if(date&&plan.outingDate!==date)throw new GroupActionError('groups.responseContextChanged');
   const existing=plan.options.find(option=>option.eventId===eventId);
   if(existing&&existing.sessionId!==sessionId)throw new GroupActionError('groups.sessionExists');
   if(plan.chosenEventId&&plan.chosenEventId!==eventId)throw new GroupActionError('groups.decisionClosed');
   if(existing&&existing.available&&(!existing.eventStatus||existing.eventStatus==='published'))return plan;
   if(plan.chosenEventId||existing)throw new GroupActionError('groups.eventUnavailable');
   const added=await this.planAction(groupId,plan.id,'proposals',{eventId,...(sourceMessageId?{sourceMessageId}:{}),...(sessionId?{sessionId}:{}),revision:plan.revision},{feedback:'inline'});
   return added?plan:undefined;
  }catch(error){
   if(sourceMessageId){
    await this.load(groupId);
    const source=this.state.messages[groupId]?.find(m=>m.id===sourceMessageId&&m.event?.id===eventId);
    const saved=this.state.groups.find(g=>g.id===groupId)?.outings.find(p=>p.id===source?.outingId);
    if(saved&&(!date||saved.outingDate===date)&&saved.options.some(o=>o.eventId===eventId&&o.sessionId===sessionId&&o.available))return saved;
   }
   throw error;
  }
 }
 private async readGroupPages(){
  const groups=new Map<string,FriendGroup>();
  let path='/outings/groups',hasMore=false;
  for(let page=0;page<this.visibleGroupPages;page++){
   const rows=parseGroups(await this.call(path));
   for(const row of rows)groups.set(row.id,row);
   const last=rows.at(-1);
   hasMore=rows.length===100&&!!last?.activityAt;
   if(!hasMore||!last)break;
   const next='/outings/groups?beforeActivity='+encodeURIComponent(last.activityAt!)+'&beforeGroup='+encodeURIComponent(last.id);
   if(next===path){hasMore=false;break}
   path=next;
  }
  return {groups:[...groups.values()],hasMore};
 }
 private async readGroup(id?:string){
  const version=this.version;
  try{const data=id?{groups:parseGroups([await this.call('/outings/groups/'+id)]),hasMore:false}:await this.readGroupPages();
   if(!this.active()||version!==this.version)return;
   const groups=data.groups;
   this.clock.sync(groups[0]?.serverNow);
   // A changing cursor can displace an authorized group. Never infer revocation
   // from a partial list. Quarantine drafts if the canonical read is offline.
   const uncertain=new Set<string>();
   if(!id&&data.hasMore){
    for(const old of this.state.groups){
     if(groups.some(g=>g.id===old.id))continue;
     try{
      const fresh=parseGroups([await this.call('/outings/groups/'+old.id)])[0]!;
      if(fresh.id!==old.id)bad();
      groups.push(fresh);
     }catch(error){if(groupErrorCode(error)!=='GROUP_ACCESS_LOST')uncertain.add(old.id)}
     if(!this.active()||version!==this.version)return;
    }
   }
   for(const fresh of groups){
    const previous=this.state.groups.find(g=>g.id===fresh.id);
    if(previous&&membershipScope(previous)!==membershipScope(fresh))this.revoke(fresh.id);
    const held=this.isolated.get(fresh.id);
    if(held){
     this.isolated.delete(fresh.id);
     if(held.scope===membershipScope(fresh))this.set({
      ...(held.draft?{drafts:{...this.state.drafts,[fresh.id]:held.draft}}:{}),
      ...(held.event?{eventDrafts:{...this.state.eventDrafts,[fresh.id]:held.event}}:{})
     });
    }
   }
   if(!id)for(const old of this.state.groups)if(!groups.some(g=>g.id===old.id)){
    const held={scope:membershipScope(old),draft:this.state.drafts[old.id],event:this.state.eventDrafts[old.id]};
    this.revoke(old.id);
    if(uncertain.has(old.id)){
     this.isolated.set(old.id,held);
     this.set({revoked:this.state.revoked.filter(key=>key!==old.id),readErrors:this.withReadError(old.id,'groups.groupLoadFailed')});
    }
   }
   const refreshLegacyOrder=!!id&&this.state.groups.length>1&&(groups[0]?.activityAt===undefined||this.state.groups.some(g=>g.activityAt===undefined))&&groups[0]?.lastSeq!==this.state.groups.find(g=>g.id===id)?.lastSeq;
   const hydrated=groups.map(g=>{
    const old=this.state.groups.find(p=>p.id===g.id);
    if(g.status!=='accepted')return g;
    const latest=old&&old.revision>g.revision?old:g;
    const page=g.primaryOuting?mergeOutings([g.primaryOuting],g.outings):g.outings;
    return {...latest,outings:mergeOutings(page,old?.outings??[])};
   });
   const next=orderGroups(id?(this.state.groups.some(g=>g.id===id)?this.state.groups.map(g=>g.id===id?hydrated[0]!:g):[...this.state.groups,...hydrated]):hydrated);
   const revoked=this.state.revoked.some(id=>groups.some(g=>g.id===id))?this.state.revoked.filter(id=>!groups.some(g=>g.id===id)):this.state.revoked;
   this.set({groups:JSON.stringify(next)===JSON.stringify(this.state.groups)?this.state.groups:next,loading:false,revoked,...(id?{readErrors:this.withReadError(id)}:{hasLoadedList:true,listError:null,groupsHasMore:data.hasMore})});
   if(id&&groups[0]?.status==='accepted'){await this.loadMessages(id);const cursor=this.readTargets.get(id);if(cursor)void this.read(id,cursor)}
   if(refreshLegacyOrder)await this.load();
  }catch(e){
   const error=await this.resolveFailure(e,id,version);
   if(error&&id)this.set({loading:false,readErrors:this.withReadError(id,error==='groups.failed'?'groups.groupLoadFailed':error)});
   if(error&&!id&&this.active()&&version===this.version){
    const status=(e as {status?:number})?.status;
    if(status===401||status===403){
     for(const group of this.state.groups)this.revoke(group.id);
     this.set({loading:false,hasLoadedList:false,listError:error});
    }else{
     this.set({loading:false,listError:error==='groups.failed'?'groups.listLoadFailed':error});
    }
   }
  }
 }
 async loadMessages(id:string,older=false){
  if(!this.active())return;const scope='messages:'+id;
  // A mutation can invalidate the poll already in flight. Keep its requested
  // refresh instead of waiting for a later timer with a stale shared-event card.
  if(this.reads.has(scope)){if(!older)this.refreshAgain.add(scope);return}
  const group=this.state.groups.find(g=>g.id===id);if(group?.status!=='accepted')return;
  this.reads.add(scope);const version=this.version,old=this.state.messages[id]??[],gap=older?this.gaps.get(id):undefined,before=older?gap??old.at(-1)?.seq:undefined;
  const params=new URLSearchParams();if(before)params.set('before',String(before));
  const referenceIds=[...new Set([...group.outings.flatMap(p=>p.options.map(o=>o.referenceMessageId).filter((v):v is string=>!!v)),...old.filter(m=>m.kind!=='text').map(m=>m.id)])].slice(0,200);
  if(referenceIds.length)params.set('references',referenceIds.join(','));
  try{const data=parseMessages(await this.call('/outings/groups/'+id+'/messages'+(params.size?'?'+params:'')));if(!this.active()||version!==this.version)return;
   // A membership change always invalidates local private history before merging.
   const boundary=this.state.groups.find(g=>g.id===id)?.visibleAfterSeq??0;
   const minimum=data.items.at(-1)?.seq;
   if(!data.hasMore){
    // A terminal ordinary page reaches the membership-visible beginning,
    // including when it was requested to fill a gap around a targeted reference.
    this.oldestMore.set(id,false);this.gaps.delete(id);
   }else{
    if(!older&&!old.length||older&&!gap)this.oldestMore.set(id,true);
    if(!older&&old.length&&minimum!==undefined&&minimum>old[0]!.seq+1)this.gaps.set(id,minimum);
    if(gap&&minimum!==undefined){const nextKnown=old.find(m=>m.seq<gap)?.seq??boundary;if(minimum>nextKnown+1)this.gaps.set(id,minimum);else this.gaps.delete(id)}
    if(minimum!==undefined&&!this.gaps.has(id)&&(data.references??[]).some(ref=>ref.seq<minimum-1&&!old.some(m=>m.id===ref.id)))this.gaps.set(id,minimum);
   }
   const messages=[...new Map([...(older?old:old.filter(m=>m.seq<(data.items.at(-1)?.seq??Infinity))),...data.items,...(data.references??[])].filter(m=>m.seq>boundary).map(m=>[m.id,m])).values()].sort((a,b)=>b.seq-a.seq);
   const more=this.gaps.has(id)||(this.oldestMore.get(id)??data.hasMore);
   const failure=this.state.messageErrors[id];
   const messageErrors=failure&&(failure.older===older||!more)?{...this.state.messageErrors,[id]:undefined}:this.state.messageErrors;
   this.set({messages:JSON.stringify(messages)===JSON.stringify(this.state.messages[id])?this.state.messages:{...this.state.messages,[id]:messages},more:this.state.more[id]===more?this.state.more:{...this.state.more,[id]:more},messageErrors});
  }catch(e){
   const error=await this.resolveFailure(e,id,version);
   if(error&&this.state.groups.some(g=>g.id===id&&g.status==='accepted')){
    const key=error==='groups.failed'?'groups.messagesLoadFailed':error;
    const previous=this.state.messageErrors[id];
    if(previous?.key!==key||previous.older!==older)this.set({messageErrors:{...this.state.messageErrors,[id]:{key,older}}});
   }
  }finally{this.reads.delete(scope);if(this.refreshAgain.delete(scope)&&this.active())void this.loadMessages(id)}
 }
 async collection(id:string,older=false){
  if(!this.active()||this.reads.has('collection:'+id)||this.state.groups.find(g=>g.id===id)?.status!=='accepted')return;this.reads.add('collection:'+id);const version=this.version,old=this.state.collection[id]??[],gap=older?this.collectionGaps.get(id)?.[0]:undefined,before=older?gap?.before??old.at(-1)?.seq:undefined;
  this.set({collectionStatus:{...this.state.collectionStatus,[id]:'loading'},collectionError:{...this.state.collectionError,[id]:null}});
  try{const data=parseMessages(await this.call('/outings/groups/'+id+'/messages?collection=events&includeShares=true'+(before?'&before='+before:'')));if(!this.active()||version!==this.version)return;
   const boundary=this.state.groups.find(g=>g.id===id)?.visibleAfterSeq??0;
   const minimum=data.items.at(-1)?.seq;if(data.hasMore&&minimum===undefined)bad();
   if(!old.length||older&&!gap||!data.hasMore)this.collectionOldestMore.set(id,data.hasMore);
   // A refreshed first page covers only its own range; retain authorized older
   // pages and the known end. Sequence gaps also cover sparse event-only feeds.
   let gaps=this.collectionGaps.get(id)??[];
   const coveredFrom=data.hasMore?minimum!:boundary;
   gaps=gaps.flatMap(g=>g.before<=coveredFrom?[g]:g.after+1<coveredFrom?[{...g,before:coveredFrom}]:[]);
   if(!older&&old.length&&data.hasMore&&minimum! > old[0]!.seq+1)gaps=[{before:minimum!,after:old[0]!.seq},...gaps];
   this.collectionGaps.set(id,gaps.sort((a,b)=>b.before-a.before));
   const retained=old.filter(m=>older&&before!==undefined&&m.seq>=before||data.hasMore&&m.seq<minimum!);
   const all=[...new Map([...retained,...data.items].filter(m=>m.seq>boundary).map(m=>[m.id,m])).values()].sort((a,b)=>b.seq-a.seq);
   const more=gaps.length>0||(this.collectionOldestMore.get(id)??data.hasMore);
   this.set({collection:{...this.state.collection,[id]:all},collectionMore:{...this.state.collectionMore,[id]:more},collectionStatus:{...this.state.collectionStatus,[id]:'success'},collectionError:{...this.state.collectionError,[id]:null}})
  }catch(e){const error=await this.resolveFailure(e,id,version);if(error&&!this.state.revoked.includes(id))this.set({collectionStatus:{...this.state.collectionStatus,[id]:'error'},collectionError:{...this.state.collectionError,[id]:error==='groups.failed'?'groups.collectionLoadFailed':error}})}finally{this.reads.delete('collection:'+id);if(this.active()&&version!==this.version&&this.state.groups.find(g=>g.id===id)?.status==='accepted')await this.collection(id,older);else if(this.active()&&this.state.collectionStatus[id]==='loading')this.set({collectionStatus:{...this.state.collectionStatus,[id]:'idle'}})}
 }
 private withReadError(key:string,error?:string){
  const previous=this.state.readErrors;
  if(previous[key]===error)return previous;
  const next={...previous};
  if(error)next[key]=error;else delete next[key];
  return next;
 }
 async loadPlan(groupId:string,planId:string,afterWrite=false){
  const key=groupId+'/'+planId;
  if(!this.active()||(!afterWrite&&this.planReads.has(key)))return;
  const serial=++this.readSerial,version=this.version;
  const group=this.state.groups.find(g=>g.id===groupId);
  this.planReads.set(key,serial);
  const current=()=>this.active()&&version===this.version&&serial===this.planReads.get(key)&&!this.state.revoked.includes(groupId);
  try{
   const plan=parsePlans([await this.call('/outings/plans/'+planId)])[0]!;
   if(!current())return;
   const owner=this.state.groups.find(g=>g.id===groupId);
   if(!owner||owner.status!=='accepted'||group&&membershipScope(group)!==membershipScope(owner))return;
   if(plan.groupId!==groupId||plan.id!==planId||plan.membershipId&&plan.membershipId!==owner.membershipId)bad();
   this.clock.sync(plan.serverNow);
   this.set({readErrors:this.withReadError(key),groups:this.state.groups.map(g=>g.id===groupId?{...g,outings:mergeOutings([plan],g.outings)}:g)});
   return plan;
  }catch(e){
   if(!current())return;
   const error=await this.resolveFailure(e,groupId,version);
   if(error&&current())this.set({readErrors:this.withReadError(key,afterWrite?'groups.sentRefreshing':error==='groups.failed'?'groups.planLoadFailed':error)});
  }finally{if(serial===this.planReads.get(key))this.planReads.delete(key)}
 }
 async loadHistory(id:string,older=false){
  if(!this.active()||this.reads.has('history:'+id)||this.state.groups.find(g=>g.id===id)?.status!=='accepted')return;this.reads.add('history:'+id);const version=this.version;
  const gap=older?this.historyGaps.get(id)?.[0]:undefined,before=older?gap?.before??this.historyCursor.get(id):undefined;
  const previous=this.state.groups.find(g=>g.id===id)?.outings??[],hadCursor=this.historyCursor.has(id);
  this.set({historyStatus:{...this.state.historyStatus,[id]:'loading'},historyError:{...this.state.historyError,[id]:null}});
  try{const data=await this.call<{items:OutingPlan[];hasMore:boolean}>('/outings/groups/'+id+'/outings'+(before?'?before='+before:''));const plans=parsePlans(data.items);if(typeof data.hasMore!=='boolean'||plans.some(p=>p.groupId!==id))bad();if(!this.active()||version!==this.version)return;
   if(data.hasMore&&!plans.length)bad();
   if(!hadCursor||older&&!gap){if(plans.length)this.historyCursor.set(id,plans.at(-1)!.id);this.historyOldestMore.set(id,data.hasMore)}
   if(!data.hasMore)this.historyOldestMore.set(id,false);
   let gaps=this.historyGaps.get(id)??[];
   const seen=new Set(plans.map(p=>p.id));
   if(!data.hasMore)gaps=[];
   else if(gap)gaps=gaps.flatMap(g=>seen.has(g.stop)?[]:g===gap?[{...g,before:plans.at(-1)!.id}]:[g]);
   else if(!older&&hadCursor&&previous.length&&plans.length&&!plans.some(p=>previous.some(old=>old.id===p.id)))gaps=[{before:plans.at(-1)!.id,stop:previous[0]!.id},...gaps];
   else if(!older)gaps=gaps.filter(g=>!seen.has(g.stop));
   this.historyGaps.set(id,gaps);
   this.set({groups:this.state.groups.map(g=>g.id===id?{...g,outings:mergeOutings(plans,g.outings)}:g),historyMore:{...this.state.historyMore,[id]:gaps.length>0||(this.historyOldestMore.get(id)??data.hasMore)},historyStatus:{...this.state.historyStatus,[id]:'success'},historyError:{...this.state.historyError,[id]:null}})
  }catch(e){const error=await this.resolveFailure(e,id,version);if(error&&!this.state.revoked.includes(id))this.set({historyStatus:{...this.state.historyStatus,[id]:'error'},historyError:{...this.state.historyError,[id]:error==='groups.failed'?'groups.historyLoadFailed':error}})}finally{this.reads.delete('history:'+id);if(this.active()&&version!==this.version&&this.state.groups.find(g=>g.id===id)?.status==='accepted')await this.loadHistory(id,older);else if(this.active()&&this.state.historyStatus[id]==='loading')this.set({historyStatus:{...this.state.historyStatus,[id]:'idle'}})}
 }
 async loadFriends(){
  if(!this.active()||this.reads.has('friends'))return;this.reads.add('friends');this.set({friendsLoading:true,friendsError:null});
  try{const friends=await this.call<PlanFriend[]>('/friends');if(!this.active())return;if(!Array.isArray(friends))bad();this.set({friends,friendsError:null})}
  catch(e){if(this.active())this.set({friendsError:groupFailure(e)})}finally{this.reads.delete('friends');this.set({friendsLoading:false})}
 }
 async catalog(query='',context?:{date?:string;city?:string},page=1){
  if(!this.active())return;const key=groupCatalogKey(query,context),replace=page===1||key!==this.state.catalogKey;
  this.set({catalogKey:key,catalogStatus:'loading',catalogLoading:true,catalogError:null,...(replace?{events:[],catalogMore:false}:{})});
  const serial=++this.catalogSerial;try{
   const params=new URLSearchParams({q:query.trim(),page:String(replace?1:page)});if(context?.city)params.set('city',canonicalPlanningCity(context.city)??context.city.trim());
   if(context?.date){params.set('nightDate',context.date);params.set('includeUnconfirmed','true')}
   const events=await this.call<PlanEvent[]>('/events?'+params);if(!Array.isArray(events))bad();
   if(!this.active()||serial!==this.catalogSerial)return;
   this.set({events:replace?events:[...new Map([...this.state.events,...events].map(e=>[e.id,e])).values()],catalogMore:events.length>=20,catalogStatus:'success',catalogError:null});
  }catch(e){if(this.active()&&serial===this.catalogSerial)this.set({catalogError:groupFailure(e),catalogStatus:'error'})}finally{if(serial===this.catalogSerial)this.set({catalogLoading:false})}
 }
 resetContextFeedback(){this.contextSerial++;this.set({contextImpact:null,contextConflict:null,contextError:null})}
 // Writes and their readbacks are ordered, independently of which control shows
 // progress. A tap on another card can queue without dimming the conversation.
 private runWrite<T>(group:string|undefined,local:boolean,work:()=>Promise<T|undefined>):Promise<T|undefined>{
  if(!this.active()||(!local&&this.state.busy))return Promise.resolve(undefined);
  const previous=this.writeTail;
  const member=this.state.groups.find(item=>item.id===group);
  const run=()=>{
   if(!this.active()||(group&&this.state.revoked.includes(group)))return Promise.resolve(undefined);
   if(previous&&member){
    const latest=this.state.groups.find(item=>item.id===group);
    if(!latest||membershipScope(member)!==membershipScope(latest))return Promise.resolve(undefined);
   }
   return work();
  };
  if(!local)this.set({busy:true});
  const result=previous?previous.then(run,run):run();
  const tail=result.finally(()=>{if(this.writeTail===tail)this.writeTail=undefined;if(!local)this.set({busy:false})});
  this.writeTail=tail;
  return tail;
 }
 editContext(group:string,plan:string,payload:OutingContextDraft):Promise<OutingPlan|undefined>{
  const g=this.state.groups.find(item=>item.id===group),p=g?.outings.find(item=>item.id===plan);
  const body=g?.serverNow||p?.serverNow?{membershipId:g?.membershipId,decisionRound:p?.decisionRound,...payload}:payload;
  return this.runWrite(group,false,()=>this.saveContext(group,plan,body));
 }
 private async saveContext(group:string,plan:string,payload:OutingContextDraft):Promise<OutingPlan|undefined>{
  const feedback=++this.contextSerial;this.version++;this.set({contextImpact:null,contextConflict:null,contextError:null});
  const version=this.version;try{
   const updated=parsePlans([await this.call('/outings/plans/'+plan+'/context','POST',payload)])[0]!;
   if(!this.active()||version!==this.version)return;if(updated.id!==plan||updated.groupId!==group)bad();
   this.set({groups:this.state.groups.map(g=>g.id===group?{...g,outings:mergeOutings([updated],g.outings)}:g)});
   await this.load(group);
   return this.active()&&!this.state.revoked.includes(group)?updated:undefined;
  }catch(e){if(!this.active()||version!==this.version)return;
   const cause=e as {code?:string;title?:string;data?:components['schemas']['OutingContextError']};const code=cause.code??cause.title??cause.data?.error;
   if(code==='CONTEXT_CONFIRMATION_REQUIRED'&&cause.data?.impact){if(feedback===this.contextSerial)this.set({contextImpact:cause.data.impact})}
   else if(code==='OUTING_EXISTS'&&isOutingId(cause.data?.existingPlanId)){if(feedback===this.contextSerial)this.set({contextConflict:cause.data.existingPlanId,contextError:'groups.contextConflict'})}
   else {const error=await this.resolveFailure(e,group,version);if(error&&feedback===this.contextSerial)this.set({contextError:code==='PLAN_CHANGED'?'groups.contextStale':error})}
   return undefined;
  }
 }
 private mutate<T>(path:string,payload:unknown,group?:string,options?:GroupActionOptions,local=options?.feedback==='inline'):Promise<T|undefined>{
  return this.runWrite(group,local,()=>this.postMutation<T>(path,payload,group,options));
 }
 private async postMutation<T>(path:string,payload:unknown,group?:string,options?:GroupActionOptions):Promise<T|undefined>{
  const version=++this.version;if(options?.feedback!=='inline')this.set({error:null});try{
   const value=await this.call<T>(path,'POST',payload);
   if(!this.active())return;
   const planId=path.split('/')[2]==='plans'?path.split('/')[3]:undefined;
   const original=this.state.groups.find(g=>g.id===group);
   await this.load(group);
   if(group&&planId&&original){
    const fresh=this.state.groups.find(g=>g.id===group);
    if(!this.active()||!fresh||membershipScope(fresh)!==membershipScope(original))return;
    const old=original.outings.find(p=>p.id===planId),updated=fresh.outings.find(p=>p.id===planId);
    if(old&&(old.serverNow||!updated||updated===old||this.state.readErrors[group]||fresh.outingsHasMore&&(updated.revision??0)<=(old.revision??0))){
     const confirmed=await this.loadPlan(group,planId,true);
     const action=path.split('/')[4];
     const result=object(payload)?payload:{};
     const mismatch=confirmed?.serverNow&&(
      action==='choose'&&(confirmed.chosenEventId!==result.eventId||confirmed.sessionId!==result.sessionId)||
      action==='proposals'&&!confirmed.options.some(o=>o.eventId===result.eventId&&o.sessionId===result.sessionId)||
      action==='date'&&confirmed.outingDate!==result.date||
      action==='attendance'&&confirmed.viewerResponse!==result.answer||
      action==='ticket-status'&&!!confirmed.declaredTicket!==!!result.declaredTicket
     );
     if(mismatch)this.set({readErrors:this.withReadError(group+'/'+planId,'groups.sentRefreshing')});
     if(!confirmed||mismatch){
      if(options?.feedback==='inline'&&this.active()&&!this.state.revoked.includes(group))throw new GroupActionError('groups.sentRefreshing');
      return;
     }
    }
    if(this.state.friendsSummary.loaded){
     if(this.friendsOutingRead)await this.friendsOutingRead;
     if(this.active()&&!this.state.revoked.includes(group))void this.loadFriendsOutings();
    }
   }
   // A refresh can outlive this session or establish that group access ended.
   // Callers use the return value to navigate and must not receive stale success.
   return this.active()&&(!group||!this.state.revoked.includes(group))?value:undefined;
  }catch(e){if(e instanceof GroupActionError)throw e;
   let error=await this.resolveFailure(e,group,version);
   const existing=(e as {data?:{existingPlanId?:string}}).data?.existingPlanId;
   if(groupErrorCode(e)==='OUTING_EXISTS'&&isOutingId(existing))this.set({contextConflict:existing,contextError:'groups.contextConflict'});
   const conflict=['OUTING_LOCKED','SESSION_EXISTS','PLAN_CHANGED','PLAN_DECIDED','PLAN_NOT_DECIDED','DATE_DECIDED','VOTING_CLOSED'].includes(groupErrorCode(e)??'');
   const planId=path.match(/^\/outings\/plans\/([^/]+)\//)?.[1];
   // A rejected old round is not retried. Read the authoritative destination
   // before allowing a deliberate new answer, even when an older poll is in flight.
   if(error&&group&&planId&&conflict&&(e as {status?:number}).status===409){
    try{
     const fresh=parsePlans([await this.call('/outings/plans/'+planId)])[0]!;
     if(!this.active()||version!==this.version)return;
     if(fresh.id!==planId||fresh.groupId!==group||fresh.membershipId&&fresh.membershipId!==this.state.groups.find(g=>g.id===group)?.membershipId)bad();
     this.set({groups:this.state.groups.map(g=>g.id===group?{...g,outings:mergeOutings([fresh],g.outings)}:g)});
     if(groupErrorCode(e)==='PLAN_CHANGED')error='groups.responseContextChanged';
    }catch(refresh){
     const failure=await this.resolveFailure(refresh,group,version);
     if(!failure)return;
     error=['groups.accessLost','groups.sessionEnded','groups.invitationPending'].includes(failure)?failure:'groups.responseRefreshFailed';
    }
   }
   if(error){if(options?.feedback==='inline')throw new GroupActionError(error);this.set({error,errorGroupId:group??path.match(/^\/outings\/groups\/([^/]+)\//)?.[1]})}return undefined}
 }
 async create(name:string,friendIds:string[],eventId?:string){const body={name:name.trim(),friendIds,...(eventId?{eventId}:{})};const result=await this.mutate<FriendGroup>('/outings/groups',{...body,requestId:this.key('group',body)});if(result){parseGroups([result]);this.ids.delete('group'+JSON.stringify(body));this.set({groups:orderGroups(this.state.groups.some(g=>g.id===result.id)?this.state.groups.map(g=>g.id===result.id?result:g):[result,...this.state.groups])})}return result}
 async action(id:string,payload:GroupAction){const group=this.state.groups.find(g=>g.id===id);
  const memberId=payload.action==='remove'?group?.members.find(m=>m.userId===payload.userId)?.membershipId:group?.membershipId;
  const result=await this.mutate('/outings/groups/'+id+'/actions',{...payload,...(group?.serverNow?{actorMembershipId:group.membershipId}:{}),...(memberId?{membershipId:memberId}:{})},['leave','decline'].includes(payload.action)?undefined:id);if(result&&['leave','decline'].includes(payload.action))this.revoke(id);return result}
 async send(id:string,eventId?:string){
  const content=eventId?'':this.state.drafts[id]??'',body={content,eventId};if(!content.trim()&&!eventId)return;if(!this.active())return;
  const current=this.state.groups.find(g=>g.id===id);
  if(current?.serverNow)Object.assign(body,{membershipId:current.membershipId});
  const requestId=this.key('message:'+id,body);if(this.sending.has(requestId))return;this.sending.add(requestId);
  try{
   this.set({sendError:null,sendErrorGroupId:id});const result=await this.mutate('/outings/groups/'+id+'/messages',{...body,requestId},id,undefined,true);
   if(result){if(eventId&&this.state.eventDrafts[id]===eventId){const eventDrafts={...this.state.eventDrafts};delete eventDrafts[id];this.set({eventDrafts})}this.ids.delete('message:'+id+JSON.stringify(body));if(!eventId&&this.state.drafts[id]===content)this.draft(id,'')}
   else this.set({sendError:'groups.messageFailed',sendErrorGroupId:id});return result;
  }finally{this.sending.delete(requestId)}
 }
 async createOuting(id:string,draft:GroupOutingDraft,options?:GroupActionOptions){
  const created=await this.mutate<OutingPlan>('/outings/groups/'+id+'/outings',{...draft,membershipId:this.state.groups.find(g=>g.id===id)?.membershipId,requestId:this.key('outing:'+id,draft)},id,options);
  if(created){parsePlans([created]);if(created.groupId!==id||created.membershipId&&created.membershipId!==this.state.groups.find(g=>g.id===id)?.membershipId)bad();this.ids.delete('outing:'+id+JSON.stringify(draft));this.set({groups:this.state.groups.map(g=>g.id===id?{...g,outings:mergeOutings([created],g.outings)}:g)})}
  return created;
 }
 planAction(group:string,plan:string,action:string,payload:unknown,options?:GroupActionOptions){
  const current=this.state.groups.find(g=>g.id===group)?.outings.find(p=>p.id===plan);
  const guarded=['availability','date','vote','proposals','choose','remove-proposal'].includes(action)&&object(payload)?{revision:current?.revision,...payload}:payload;
  const membershipId=this.state.groups.find(g=>g.id===group)?.membershipId;
  const legacy=membershipId&&object(guarded)&&['vote','attendance','proposals'].includes(action)?{...guarded,membershipId,...(action==='attendance'?{requestId:this.newId()}:{})}:guarded;
  const scoped=!!current?.serverNow||!!this.state.groups.find(g=>g.id===group)?.serverNow;
  const body=scoped&&object(legacy)?{membershipId,decisionRound:current?.decisionRound,
   ...(['choose','vote','remove-proposal'].includes(action)?{sessionId:current?.options.find(o=>o.eventId===legacy.eventId)?.sessionId}:{}),...legacy}:legacy;
  return this.mutate('/outings/plans/'+plan+'/'+action,body,group,options)
 }
 async read(id:string,seq:number):Promise<boolean>{
  if(!this.active()||this.state.groups.find(g=>g.id===id)?.status!=='accepted'||!Number.isSafeInteger(seq)||seq<=0)return false;
  this.readTargets.set(id,Math.max(seq,this.readTargets.get(id)??0));
  if((this.readAcknowledged.get(id)??0)>=seq)return true;
  const scope='read:'+id;if(this.reads.has(scope))return false;this.reads.add(scope);
  const target=this.readTargets.get(id)!,version=this.version;let acknowledged=false;
  try{await this.call('/outings/groups/'+id+'/actions','POST',{action:'read',seq:target});if(this.active()&&version===this.version){this.readAcknowledged.set(id,target);acknowledged=true}}
  catch{/* Keep the desired cursor; the next focused group poll retries it. */}
  finally{this.reads.delete(scope);if(acknowledged&&(this.readTargets.get(id)??0)>target)void this.read(id,this.readTargets.get(id)!)}
  return acknowledged;
 }
}
