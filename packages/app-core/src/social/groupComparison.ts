import type {Copy} from '../i18n/translate';
import {productToday} from '../events/discoveryFilters';
import {formatRon} from '../events/serviceFee';
import type {OutingPlan} from '../outings/model';
import {GroupActionError, type FriendGroup, type GroupsStore, type GroupMessage} from './groups';
import {currentProposal, decisionState, groupEventStamp, groupVoteDate, isCanonicalGroupReference, isCurrentOutingMessage, type GroupConversationRow} from './groupPresentation';

type Proposal = OutingPlan['options'][number];
export type BallotChoice = {key:string; revision?:number; round:string};

export function comparisonRound(group:FriendGroup,plan:OutingPlan) {
  return [group.id,group.membershipId??group.joinedAt,plan.id,plan.decisionRound,plan.outingDate].join(':');
}
export function proposalKey(option:Proposal) {
  return option.eventId+':'+(option.sessionId??'');
}

function authorized(group:FriendGroup,plan:OutingPlan,actor?:string) {
  return !!actor && group.status==='accepted' && plan.status==='accepted' &&
    (!plan.groupId || plan.groupId===group.id) && (!plan.membershipId || group.membershipId===plan.membershipId) &&
    group.members.some(m=>m.userId===actor&&m.status==='accepted') &&
    plan.members.some(m=>m.userId===actor&&m.status==='accepted');
}

export function voteProgress(votes:number, eligible?:number) {
  if(eligible==null || !Number.isSafeInteger(eligible) || eligible<0)return null;
  return eligible===0 ? 0 : Math.max(0,Math.min(1,votes/eligible));
}

function slotLabel(option:Proposal,language:string,now:number) {
  const stamp=groupEventStamp(option.startTime,language,now);
  if(!stamp)return '';
  // The civil day of a session can differ from the night used to group events.
  const day=productToday(new Date(option.startTime));
  return groupVoteDate(day,language,now,true)+' · '+stamp.time;
}

export function outingComparison(group:FriendGroup,plan:OutingPlan,actor:string|undefined,language:string,copy:Copy,now=Date.now(),offline=false) {
  const member=authorized(group,plan,actor);
  const canDecide=member && plan.canDecide!==false && !plan.locked && actor===plan.ownerId && !offline && plan.revision!=null;
  const round=comparisonRound(group,plan);
  const options=member?plan.options.filter(o=>currentProposal(plan,o,now)).map(option=>{
    const decision=decisionState(plan,actor,{group,eventId:option.eventId,now});
    const voters=decision.choices[0]!.members;
    const price=option.totalPriceRon??option.priceRon;
    const tag=price==null||!Number.isFinite(price)||price<0 ? undefined :
      price===0 ? copy('groups.voteFree') : formatRon(price);
    const proposer=group.members.find(m=>m.status==='accepted'&&m.userId===option.proposedBy);
    return {
      option,key:proposalKey(option),voters,proposer,canVote:decision.canVote&&!offline,
      votes:voters.length,voterLimit:3,ratio:voteProgress(voters.length,decision.eligible),
      slot:slotLabel(option,language,now),meta:[option.location?.trim(),tag].filter(Boolean).join(' · '),
      supported:decision.current==='yes',
      count:copy(voters.length===1?'groups.ballotSingle':'groups.ballotVotes',{count:voters.length}),
      venue:[option.location||plan.city,slotLabel(option,language,now)].filter(Boolean).join(' · '),
      price:price==null?undefined:price.toLocaleString(language.startsWith('ro')?'ro-RO':'en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' RON',
    };
  }):[];
  const digits=options.reduce((size,item)=>Math.max(size,String(item.votes).length),2);
  return {options,round,heading:groupVoteDate(plan.outingDate,language,now,true),voterWidth:75+8*(digits-2),
    date:groupVoteDate(plan.outingDate,language,now),canDecide:canDecide&&options.length>0,revision:plan.revision};
}
export type Comparison=ReturnType<typeof outingComparison>;
export function confirmedSelection(ballot:Comparison,choice?:BallotChoice) {
  if(!ballot.canDecide || !choice || choice.round!==ballot.round || choice.revision!==ballot.revision)return;
  return ballot.options.find(item=>item.key===choice.key);
}

export async function submitComparison(store:GroupsStore,groupId:string,planId:string,actor:string|undefined,ballot:Comparison,key:string,action:'vote'|'choose') {
  const state=store.getSnapshot();
  const group=state.groups.find(g=>g.id===groupId);
  const plan=group?.outings.find(p=>p.id===planId);
  const item=ballot.options.find(o=>o.key===key);
  const option=plan?.options.find(o=>proposalKey(o)===key);
  if(!group||!plan||!item||!option||!authorized(group,plan,actor)||state.revoked.includes(groupId)||
    state.readErrors[groupId]||state.readErrors[groupId+'/'+planId]||
    plan.revision!==ballot.revision||comparisonRound(group,plan)!==ballot.round||!currentProposal(plan,option,store.now?.()??Date.now()))
    throw new GroupActionError('groups.responseContextChanged');
  const eventId=option.eventId;
  const vote=decisionState(plan,actor,{group,eventId,now:store.now?.()});
  if(action==='choose' ? !ballot.canDecide || plan.ownerId!==actor : !item.canVote || !vote.canVote || item.supported!==(vote.current==='yes'))
    throw new GroupActionError('groups.responseContextChanged');
  const payload=action==='choose'?{sessionId:option.sessionId,membershipId:group.membershipId}:item.supported?{remove:true}:{answer:'yes'};
  const ok=await store.planAction(groupId,planId,action,{...payload,eventId,revision:plan.revision},{feedback:'inline'});
  const fresh=store.getSnapshot().groups.find(g=>g.id===groupId);
  if(!ok||!fresh||fresh.membershipId!==group.membershipId||fresh.joinedAt!==group.joinedAt)throw new GroupActionError('groups.accessLost');
  const latest=fresh.outings.find(item=>item.id===planId);
  if(!latest||!authorized(fresh,latest,actor))throw new GroupActionError('groups.accessLost');
  if(latest.serverNow&&action==='vote'){
    const current=latest.options.find(o=>proposalKey(o)===key);
    const yes=decisionState(latest,actor,{group:fresh,eventId,now:store.now()}).current==='yes';
    if(!current||yes===item.supported)throw new GroupActionError('groups.sentRefreshing');
  }
  if(store.getSnapshot().readErrors[groupId]||store.getSnapshot().readErrors[groupId+'/'+planId])throw new GroupActionError('groups.responseRefreshFailed');
}

export type Selection = {choice?:BallotChoice;pending?:boolean;error?:string};
export function chooseProposal(ballot:Comparison,key:string):Selection {
  return {choice:{key,round:ballot.round,revision:ballot.revision}};
}

export async function saveComparison(store:GroupsStore,groupId:string,planId:string,actor:string|undefined,ballot:Comparison,key:string,action:'vote'|'choose') {
  try {
    await submitComparison(store,groupId,planId,actor,ballot,key,action);
    return undefined;
  } catch(error) {
    return error instanceof GroupActionError ? error.key : 'groups.failed';
  }
}

// Serialize distinct taps per mounted round. Only the next intent after a
// successful write may use its refreshed revision. The normal submission
// checks still enforce membership, round, session and the original vote.
export function createChatVotes(store:GroupsStore,groupId:string,planId:string,actor?:string) {
  type Result=Promise<string|undefined>;
  const pending=new Map<string,Result>();
  let tail:Result|undefined;
  function submit(ballot:Comparison,key:string):Result {
    const duplicate=pending.get(key);
    if(duplicate)return duplicate;
    const previous=tail;
    const task=previous ? previous.then(error=>{
      if(error)return error;
      const group=store.getSnapshot().groups.find(g=>g.id===groupId);
      const plan=group?.outings.find(p=>p.id===planId);
      if(!group||!plan||comparisonRound(group,plan)!==ballot.round)return 'groups.responseContextChanged';
      return saveComparison(store,groupId,planId,actor,{...ballot,revision:plan.revision},key,'vote');
    }) : saveComparison(store,groupId,planId,actor,ballot,key,'vote');
    const result=task.finally(()=>{
      pending.delete(key);
      if(tail===result)tail=undefined;
    });
    pending.set(key,result);
    tail=result;
    return result;
  }
  return {submit};
}

export type ChatAnchor={id:string;plan:OutingPlan;kind:'ballot'|'date'|'single'|'chosen';sources:Set<string>;poster?:GroupMessage};
export type AnchorMemory={scope:string;ids:Map<string,string>};

// Messages provide provenance and a place in the timeline, never the list
// of options. A targeted reference may precede the loaded page by many rows.
export function chatAnchors(group:FriendGroup,actor:string|undefined,rows:readonly GroupConversationRow[],previous?:AnchorMemory,now=Date.now()) {
  const scope=[group.id,actor,group.membershipId??group.joinedAt,group.visibleAfterSeq].join(':');
  const anchors=new Map<string,ChatAnchor>();
  const ids=new Map<string,string>();
  const references=new Map<string,GroupMessage[]>();
  for(const row of rows) {
    if(row.kind!=='message')continue;
    const m=row.message;
    if(!m.outingId||m.seq<=group.visibleAfterSeq||(!isCanonicalGroupReference(m)&&m.kind!=='outing'))continue;
    const groupRefs=references.get(m.outingId)??[];
    groupRefs.push(m);
    references.set(m.outingId,groupRefs);
  }
  for(const plan of group.outings) {
    if(!authorized(group,plan,actor)||!plan.outingDate||plan.destinationInvalid||
       plan.lifecycle==='completed'||plan.lifecycle==='cancelled'||Date.parse(plan.expiresAt)<=now)continue;
    const chosen=plan.chosenEventId;
    const options=plan.options.filter(o=>chosen?o.eventId===chosen&&o.sessionId===plan.sessionId:currentProposal(plan,o,now));
    const sources=(references.get(plan.id)??[]).filter(m=>{
      if(!m.event)return !chosen&&!plan.options.length&&!m.outingContext?.change&&isCurrentOutingMessage(m,plan);
      if(!chosen&&m.event.status!=='published')return false;
      const option=(chosen?plan.options:options).find(o=>o.eventId===m.event!.id);
      if(chosen&&option?.eventId!==chosen&&(!option?.available||plan.previousEvents?.some(old=>old.eventId===option.eventId)))return false;
      if(!option||!isCanonicalGroupReference(m)||option.referenceMessageId&&option.referenceMessageId!==m.id)return false;
      const snap=m.outingContext;
      return (!snap?.sessionId||snap.sessionId===option.sessionId) &&
        (!snap?.chosenEventId||snap.decisionRound===plan.decisionRound);
    }).sort((a,b)=>a.seq-b.seq);
    const retained=previous?.scope===scope?previous.ids.get(plan.id):undefined;
    const poster=chosen?sources.find(m=>m.event?.id===chosen):undefined;
    if(chosen&&!poster)continue;
    const anchor=sources.find(m=>m.id===retained)??poster??sources[0];
    if(!anchor)continue;
    ids.set(plan.id,anchor.id);
    anchors.set(plan.id,{id:anchor.id,plan,kind:chosen?'chosen':options.length>=2?'ballot':options.length?'single':'date',
      sources:new Set(sources.map(m=>m.id)),poster});
  }
  return {anchors,memory:{scope,ids}};
}

export function chatDecision(anchor:ChatAnchor|undefined,message:GroupMessage,group:FriendGroup,actor:string|undefined,language:string,copy:Copy,offline:boolean,now=Date.now()) {
  if(!anchor||!anchor.sources.has(message.id))return;
  // With a confirmed destination at its own source, the other real shares
  // can keep their compact historical presentation (including old tickets).
  if(anchor.poster?.id===anchor.id)return;
  const source=message.event;
  const author=message.username||group.members.find(m=>m.userId===message.senderId&&m.status==='accepted')?.username;
  const credit=source&&author?copy('groups.ballotProposed',{name:author,event:source.title}):source?.title;
  if(anchor.id!==message.id)return {kind:'credit' as const,credit};
  if(anchor.kind==='ballot')return {kind:'ballot' as const,credit,ballot:outingComparison(group,anchor.plan,actor,language,copy,now,offline)};
  if(anchor.poster&&anchor.poster.id!==message.id)return {kind:'chosen' as const,credit,poster:anchor.poster};
  if(anchor.kind==='date')return {kind:'date' as const, label:[groupVoteDate(anchor.plan.outingDate,language),anchor.plan.city].filter(Boolean).join(' · ')};
}

/** Only the transparent tip overlaps the top pixel of the pinned surface. */
export function chatFadeHeight(headerBottom:number,pinTop?:number) {
  return Math.max(0,pinTop==null?headerBottom+3:pinTop+1);
}

export function chatFade(topDistance:number,bottomDistance:number) {
  const ramp=(a:number,b:number,x:number)=>{
    const t=Math.max(0,Math.min(1,(x-a)/(b-a)));
    return t*t*(3-2*t);
  };
  return {top:ramp(0,40,topDistance),bottom:ramp(0,32,bottomDistance)};
}
