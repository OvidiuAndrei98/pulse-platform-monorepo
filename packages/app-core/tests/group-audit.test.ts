import {coordination,meetingDraft,proposalSlot} from '../src/social/groupCoordination';
import {groupConversationRows,groupChatUpdate,changeNotice} from '../src/social/groupPresentation';
import {type GroupMessage} from '../src/social/groups';
import {outingComparison} from '../src/social/groupComparison';
import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {GroupsStore,groupTicketReadiness,preferredGroupOuting,type FriendGroup} from '../src/social/groups';
import {decisionState,pinnedOutingPresentation} from '../src/social/groupPresentation';
import {groupOutingRows} from '../src/social/groupCollections';
import {outingTicketActions,eligibleTicketTier} from '../src/outings/experience';
import type {OutingPlan,OutingsRequest} from '../src/outings/model';

const id=(n:number)=>'cccccccc-1111-4111-8111-'+String(n).padStart(12,'0');
const now=Date.parse('2026-12-17T17:00:00Z');
const member={userId:id(2),status:'accepted' as const,username:'QA',attendance:'yes' as const,ticketState:'valid' as const};
const p:OutingPlan={id:id(10),status:'accepted',groupId:id(1),title:'Friday',ownerId:id(2),outingDate:'2026-12-18',
 expiresAt:'2026-12-19T04:00Z',revision:1,decisionRound:1,options:[],members:[member]};
const g:FriendGroup={id:id(1),status:'accepted',revision:1,lastSeq:0,unread:0,muted:false,visibleAfterSeq:0,
 ownerId:id(2),name:'QA',members:[member],outings:[p],outingsHasMore:false,preview:''};
const option={eventId:id(3),title:'Roof',location:'Club',available:true,startTime:'2026-12-18T20:00Z'};
const t=(s:string)=>s;

test('Friends drops expired live on a 503, recovers on 200 and clears on 403',async()=>{
 let time=Date.parse('2026-11-20T21:59:59Z'),status=200;
 const request:OutingsRequest=async<T>()=>{
  if(status!==200)throw {status};
  return {serverNow:new Date(time).toISOString(),items:[{groupId:g.id,outingId:p.id,groupName:g.name,members:[member],outingDate:'2026-11-20',stage:'ongoing',destination:{title:'After Dark',startTime:'2026-11-20T11:29Z'},endsAt:'2026-11-20T22:00Z'}],hasMore:false} as T;
 };
 const store=new GroupsStore(request,()=>true,()=>id(99),()=>time);
 await store.loadFriendsOutings();assert.equal(store.getSnapshot().friendsSummary.items.length,1);
 status=503;time=now;await store.loadFriendsOutings();
 assert.ok(store.getSnapshot().friendsSummary.error);assert.deepEqual(store.getSnapshot().friendsSummary.items,[]);
 status=200;time=Date.parse('2026-11-20T21:59:59Z');await store.loadFriendsOutings();
 assert.equal(store.getSnapshot().friendsSummary.items.length,1);
 status=403;await store.loadFriendsOutings();assert.deepEqual(store.getSnapshot().friendsSummary.items,[]);
});

test('a session is part of proposal identity, identical gestures coalesce',async()=>{
 const sessions:string[]=[];
 const request:OutingsRequest=async<T>(path:string,method:string,body:any)=>{
  if(method==='POST'){
   sessions.push(body.sessionId);
   return {...p,id:body.sessionId,outingDate:body.date,options:[{...option,sessionId:body.sessionId}]} as T;
  }
  return (path.endsWith('/messages')?{items:[],hasMore:false}:g) as T;
 };
 const store=new GroupsStore(request,()=>true,()=>id(99));
 await store.load(g.id);
 const add=(day:string,n:number)=>store.proposeFriendsEvent(g.id,option.eventId,day,id(n),id(77));
 const a=add('2026-12-20',21),b=add('2026-12-21',22);
 assert.equal(a,add('2026-12-20',21));
 const pair=await Promise.all([a,b]);
 assert.deepEqual(pair.map(x=>x?.id),[id(21),id(22)]);assert.deepEqual(sessions,[id(21),id(22)]);
});
test('primary outside first page stays visible and a vote gets a post-write plan read',async()=>{
 const group={...g,primaryOuting:p,activeOutingCount:2,outingsHasMore:true,outings:[{...p,id:id(25),outingDate:'2026-12-25',expiresAt:'2026-12-26T04:00Z'},
 ...Array.from({length:19},(_,i)=>({...p,id:id(30+i),lifecycle:'completed' as const}))]};
 let reads=0;
 const request:OutingsRequest=async<T>(path:string,method:string)=>{
  if(method==='POST')return {ok:true} as T;
  if(path==='/outings/plans/'+p.id){reads++;return {...p,revision:2,options:[{...option,reactions:[{userId:member.userId,answer:'yes'}]}]} as T}
  return (path.includes('/messages')?{items:[],hasMore:false}:group) as T;
 };
 const store=new GroupsStore(request,()=>true,()=>id(99));await store.load(g.id);
 const plans=()=>store.getSnapshot().groups[0]!.outings;
 assert.equal(preferredGroupOuting(plans(),now)?.id,p.id);
 await store.planAction(g.id,p.id,'vote',{eventId:option.eventId,answer:'yes'});
 assert.equal(reads,1);assert.equal(plans().find(x=>x.id===p.id)?.revision,2);
});
test('only an actual running session takes precedence, expired poll dates reject votes',()=>{
 const poll={...p,outingDate:undefined,candidateDates:['2026-12-15','2026-12-22'].map(date=>({date,responses:[]})),expiresAt:'2026-12-23T04:00Z'};
 const live={...p,id:id(11),outingDate:'2026-12-17',chosenEventId:option.eventId,options:[{...option,startTime:'2026-12-17T16:00Z',endTime:'2026-12-17T18:00Z'}]};
 assert.equal(preferredGroupOuting([poll,live],now)?.id,live.id);
 assert.equal(decisionState(poll,member.userId,{date:'2026-12-15',now}).canVote,false);
 assert.equal(preferredGroupOuting([poll,live],now+3600000)?.id,poll.id);
});
test('an uncertain destination never authorizes checkout or a ticket, gate closes exactly',()=>{
 const plan={...p,lifecycle:'event_selected' as const,sessionId:id(21),chosenEventId:option.eventId,
  options:[{...option,sessionId:id(22)}]};
 for(const opt of [plan.options[0]!,{...option,title:'',sessionId:id(21),eventStatus:'draft'},{...option,sessionId:id(21),lastEntryAt:new Date(now).toISOString()}]){
  const candidate={...plan,options:[opt]};
  assert.equal(outingTicketActions(candidate,member.userId,[],[],now).active,false);
  assert.equal(eligibleTicketTier(candidate,{sessionIds:[id(21)]},now),false);
  assert.equal(groupTicketReadiness(candidate,member.userId,'ready',[],now).allConfirmedReady,false);
 }
});
test('future cancellation remains actionable without disclosing a redacted poster',()=>{
 const cancelled={...p,lifecycle:'cancelled' as const,destinationInvalid:true,chosenEventId:option.eventId,options:[{...option,title:' ',eventStatus:'draft'}]};
 const pin=pinnedOutingPresentation([cancelled],'en',t,now);
 assert.ok(pin?.title.trim());assert.equal(pin.covers.length,0);
 assert.equal(groupOutingRows({...g,outings:[cancelled]},'en',t,now)[0]?.past,false);
});
test('four ideas in history are never labelled as an empty proposal list',()=>{
 const options=Array.from({length:4},(_,i)=>({...option,eventId:id(40+i)}));
 const row=groupOutingRows({...g,outings:[{...p,options}]},'en',t,now+3*86400000)[0]!;
 assert.ok(row.past);assert.equal(row.photos.length,2);
});

test('closed votes remain decidable by the owner at the exact millisecond',()=>{
 const decisionAt=new Date(now).toISOString();
 const plan={...p,decisionAt,options:[option,{...option,eventId:id(4)}]};
 for(const delta of [-1,0,1]){
  const choices=outingComparison(g,plan,member.userId,'en',t,now+delta);
  assert.equal(choices.options.length,2);
  assert.equal(choices.canDecide,true);
  assert.equal(choices.options[0]?.canVote,delta<0);
  assert.equal(outingComparison(g,plan,id(5),'en',t,now+delta).canDecide,false);
  assert.equal(outingComparison(g,plan,member.userId,'en',t,now+delta,true).canDecide,false);
 }
});
test('protected identity still permits meetup, but stale, ended or unpaid contexts cannot replace it',()=>{
 const plan={...p,serverNow:new Date(now).toISOString(),membershipId:id(77),chosenEventId:option.eventId,locked:true,canCreateSuccessor:true,options:[option]};
 const view=coordination(plan,p.ownerId,now);
 assert.equal(view.reopen,false);
 assert.equal(view.edit,false);
 assert.equal(view.rename,true);
 assert.equal(view.meeting,true);
 assert.equal(view.replace,p.outingDate);
 assert.equal(coordination({...plan,lockReason:'payment'},p.ownerId,now).replace,undefined);
 assert.equal(coordination({...plan,closedAt:new Date(now).toISOString()},p.ownerId,now).meeting,false);
 assert.equal(coordination(plan,id(5),now).replace,undefined);
 assert.equal(meetingDraft(plan,'Here','01:15')?.at,'2026-12-18T23:15:00.000Z');
 assert.equal(meetingDraft(plan,'Here','25:00'),undefined);
 assert.equal(meetingDraft({...plan,outingDate:'2026-03-28'},'Here','03:15'),undefined);
});
test('the 8th slot may be replaced explicitly only by the owner and only if unavailable',()=>{
 const options=Array.from({length:8},(_,i)=>({...option,eventId:id(i+40),available:i!==6}));
 const full={...p,serverNow:new Date(now).toISOString(),options};
 assert.equal(proposalSlot(full,p.ownerId,id(50),now).retired?.eventId,id(46));
 assert.equal(proposalSlot(full,id(99),id(50),now).full,true);
 assert.equal(proposalSlot({...full,locked:true},p.ownerId,id(50),now).full,true);
});
test('compatible official edits keep both facts and one reminder. Different sessions and chat gaps stay separate',()=>{
 const context={decisionRound:2,source:'organizer' as const,city:'A',candidateDates:[],title:p.title,outingDate:p.outingDate,chosenEventId:option.eventId,
  previousStartTime:'2026-12-18T18:00Z',startTime:'2026-12-18T19:00Z',change:'time' as const,reconfirm:true};
 const message:GroupMessage={id:id(70),kind:'outing',seq:12,senderId:id(6),username:'QA',content:'',createdAt:'2026-12-17T17:02Z',outingId:p.id,outingContext:context};
 const last:GroupMessage={...message,id:id(71),seq:13,outingContext:{...context,change:'location',decisionRound:3,previousStartTime:context.startTime,previousLocation:'A',location:'B'}};
 assert.equal(groupConversationRows([last,message],[p]).length,1);
 const result=groupChatUpdate([last,message],new Map(),'ro',t);
 assert.match(result!.summary,/20:00 → 21:00/);
 assert.match(result!.summary,/A → B/);
 assert.equal(result!.summary.split('groups.stillComing').length,2);
 for(const other of [{...last,seq:14},{...last,senderId:id(7)},{...last,outingId:id(88)},{...last,outingContext:{...last.outingContext!,sessionId:id(44)}}])
   assert.equal(groupConversationRows([message,other],[p]).length,2);
 assert.equal(changeNotice({...context,change:'moved'},'ro',t),'groups.scheduleChange');
});
test('acknowledged vote and failed targeted read may be recovered without a second write',async()=>{
 const plan={...p,options:[option],serverNow:new Date(now).toISOString(),membershipId:id(12)};
 const group={...g,serverNow:plan.serverNow,membershipId:plan.membershipId,outings:[plan]};
 let writes=0,fail=true;
 const request:OutingsRequest=async<T>(path:string,method:string)=>{
  if(method==='POST'){writes++;return {ok:true} as T}
  if(path==='/outings/plans/'+p.id){
   if(fail)throw {status:503};
   return {...plan,revision:2,options:[{...option,reactions:[{userId:member.userId,answer:'yes'}]}]} as T;
  }
  return (path.includes('/messages')?{items:[],hasMore:false}:group) as T;
 };
 const store=new GroupsStore(request,()=>true,()=>id(99));
 await store.load(g.id);
 await assert.rejects(store.planAction(g.id,p.id,'vote',{eventId:option.eventId,answer:'yes'},{feedback:'inline'}),/sentRefreshing/);
 assert.equal(store.getSnapshot().readErrors[g.id+'/'+p.id],'groups.sentRefreshing');
 fail=false;
 await store.loadPlan(g.id,p.id,true);
 assert.equal(store.getSnapshot().readErrors[g.id+'/'+p.id],undefined);
 assert.equal(writes,1);
});
