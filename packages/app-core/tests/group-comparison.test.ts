import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {chatEventCard} from '../src/social/chatEventCard';
import {chatAnchors, chatFade, chatFadeHeight, chooseProposal, confirmedSelection, createChatVotes, outingComparison, saveComparison, voteProgress} from '../src/social/groupComparison';
import {visibleGroupRows, groupOutingPredecessors, decisionState} from '../src/social/groupPresentation';
import type {FriendGroup, GroupMessage, GroupsStore} from '../src/social/groups';

const {chatCase}=createRequire(import.meta.url)('./fixtures/groupChatCases.cjs');
const now=Date.parse('2026-12-22T18:00Z');
function reopened(time=now) {
 const {group,message,actor}:{group:FriendGroup;message:GroupMessage;actor:string}=chatCase(10,time);
 const plan=group.outings[0]!, first=plan.options[0]!;
 first.title=message.event!.title='ROOF TOP';
 const event={...message.event!,title:'Lost Night',id:first.eventId.replace(/10$/,'11')};
 const id=message.id.replace(/01$/,'02');
 const second={...message,id,seq:82,eventId:event.id,event,referenceMessageId:id};
 plan.options.push({...first,title:event.title,eventId:event.id,referenceMessageId:id});
 plan.previousEvents=[{eventId:first.eventId,title:first.title,changedAt:'2026-12-21T18:00:00Z',hasTicket:false}];
 const card=(m:GroupMessage)=>chatEventCard({group,actor,message:m,event:m.event,now,language:'en',timeZone:'Europe/Bucharest',copy:k=>k});
 return {group,actor,plan,message,second,card};
}

test('reopened outing keeps both current proposals votable across history pages',()=>{
 const {card,message,second}=reopened();
 for(const source of [message,second]) {
  assert.equal(card(source)?.state,'comparing',source.event!.title);
  assert.equal(card(source)?.canSupport,true);
 }
});

const copy=(key:string)=>key;
test('one vote per eligible member per option, without dividing by the leader or the votes cast',()=>{
 const {group,plan,actor}=reopened();
 const me=plan.members[0]!,other=plan.members[1]!;
 const [first,second]=plan.options;
 plan.members.push(me,{...me,userId:'alex'}, {...me,userId:'dan'}, {...me,userId:'invited',status:'pending'});
 const yes=(userId:string)=>({userId,answer:'yes' as const});
 first!.reactions=[yes(actor),yes(actor),yes(other.userId),yes('alex'),yes('invited'),yes('former')];
 second!.reactions=[yes('dan')];
 const results=()=>outingComparison(group,plan,actor,'en',copy,now).options.map(o=>[o.votes,o.ratio,o.supported]);
 assert.deepEqual(results(),[[3,.75,true],[1,.25,false]]);
 second!.reactions.push(yes(actor));
 assert.deepEqual(results(),[[3,.75,true],[2,.5,true]]);
 first!.reactions.push(yes('dan'));
 assert.deepEqual(results(),[[4,1,true],[2,.5,true]]);
 first!.reactions=[];
 assert.deepEqual(results(),[[0,0,false],[2,.5,true]]);
 assert.equal(voteProgress(1,0),0);
 assert.equal(voteProgress(5,2),1);
 assert.equal(voteProgress(-1,4),0);
 assert.equal(voteProgress(1,undefined),null);
});

test('session clocks use Bucharest civil dates across midnight, year change and daylight saving',()=>{
 const {group,plan,actor}=reopened();
 const [first,second]=plan.options;
 Object.assign(first!,{location:'BARTINI Rooftop',priceRon:79,totalPriceRon:85.90});
 Object.assign(second!,{startTime:'2026-12-25T22:30:00Z',location:'Sephora',priceRon:50});
 const current=()=>outingComparison(group,plan,actor,'en',copy,now);
 assert.equal(current().heading,'Fri, 25 Dec');
 assert.deepEqual(current().options.map(o=>[o.slot,o.meta]),[
  ['Fri, 25 Dec · 22:00','BARTINI Rooftop · 85,90 RON'],['Sat, 26 Dec · 00:30','Sephora · 50 RON']
 ]);
 second!.sessionId=plan.id;
 second!.startTime='2026-12-31T22:30:00Z';
 delete second!.priceRon;
 assert.equal(current().options[1]?.slot,'Fri, 1 Jan 2027 · 00:30');
 assert.equal(current().options[1]?.meta,'Sephora');
 second!.priceRon=0;
 second!.startTime='2027-03-28T01:15:00Z';
 assert.equal(current().options[1]?.slot,'Sun, 28 Mar 2027 · 04:15');
 assert.equal(current().options[1]?.meta,'Sephora · groups.voteFree');
 second!.startTime='';
 assert.equal(current().options[1]?.slot,'');
});

test('rapid votes coalesce repeated gestures and only advance after a successful refresh',async()=>{
 for(const outcome of ['ok','lost','new-round','offline','cancelled','closed','timeout']){
  const {group,plan,actor}=reopened(Date.now());
  const ballot=outingComparison(group,plan,actor,'en',copy);
  const [a,b]=ballot.options;
  const sent:number[]=[];
  const state={groups:[group],readErrors:{} as Record<string,string>,revoked:[]};
  const store={getSnapshot:()=>state,planAction:async (_g:string,_p:string,_action:string,body:{revision:number,eventId:string})=>{
   sent.push(body.revision);
   await Promise.resolve();
   if(outcome==='timeout')throw Error('timeout');
   plan.revision=body.revision+1;
   plan.options.find(o=>o.eventId===body.eventId)!.reactions=[{userId:actor,answer:'yes'}];
   if(outcome==='lost')group.members=[];
   if(outcome==='new-round')plan.decisionRound=7;
   if(outcome==='offline')state.readErrors[group.id]='offline';
   if(outcome==='cancelled')plan.options[1]!.eventStatus='cancelled';
   if(outcome==='closed')plan.decisionAt=new Date(Date.now()-1000).toISOString();
   return true;
  }} as unknown as GroupsStore;
  const queue=createChatVotes(store,group.id,plan.id,actor);
  const initial=queue.submit(ballot,a!.key);
  assert.equal(queue.submit(ballot,a!.key),initial);
  const next=queue.submit(ballot,b!.key);
  assert.equal(sent.length,1);
  if(outcome==='ok'){
   assert.equal(await next,undefined);
   assert.deepEqual(sent,[ballot.revision,ballot.revision!+1]);
  }else{
   assert.ok(await next,outcome);
   assert.equal(sent.length,1,outcome);
  }
 }
});

function timeline(group:FriendGroup,...messages:GroupMessage[]){
 return visibleGroupRows(messages,group.outings,groupOutingPredecessors(messages),'en',copy);
}

test('the initial date has one actionable slot, while a date change is still an update',()=>{
 const {message,group,actor}=chatCase(2,now) as ReturnType<typeof reopened>;
 assert.equal(timeline(group,message)[0]?.kind,'updates');
 delete message.outingContext!.change;
 delete message.outingContext!.previousDate;
 const rows=timeline(group,message);
 assert.equal(rows[0]?.kind,'message');
 assert.equal(chatAnchors(group,actor,rows,undefined,now).anchors.get(message.outingId!)?.kind,'date');
});

test('one visible source is sufficient, pagination retains it, and loss of visibility removes it',()=>{
 const {group,message,second,actor,plan}=reopened();
 const render=(rows:ReturnType<typeof timeline>,old?:ReturnType<typeof chatAnchors>)=>chatAnchors(group,actor,rows,old?.memory,now);
 assert.equal(render([]).anchors.size,0);
 const recent=render(timeline(group,second));
 assert.equal(recent.anchors.get(plan.id)?.kind,'ballot');
 const both=timeline(group,message,second);
 assert.equal(render(both,recent).anchors.get(plan.id)?.id,second.id);
 group.visibleAfterSeq=second.seq;
 assert.equal(render(both,recent).anchors.size,0);
 group.visibleAfterSeq=0;
 plan.membershipId=actor;
 assert.equal(render(both,recent).anchors.size,0);
});

test('unlinked shares stay independent and same-day outings have separate decisions',()=>{
 const {group,message,second,actor,plan}=reopened();
 const share={...message,outingId:undefined,referenceMessageId:undefined};
 assert.equal(chatAnchors(group,actor,timeline(group,share),undefined,now).anchors.size,0);
 group.outings.push({...plan,id:actor,options:plan.options.slice(1)});
 second.outingId=actor;
 const {anchors}=chatAnchors(group,actor,timeline(group,message,second),undefined,now);
 assert.equal(anchors.size,2);
 assert.equal(anchors.get(actor)?.kind,'single');
 assert.equal(anchors.get(plan.id)?.kind,'ballot');
});

test('a removed former destination exposes only the matching personal ticket',()=>{
 const {plan,card,message}=reopened();
 plan.options.shift();
 plan.previousEvents![0]!.hasTicket=true;
 assert.equal(card(message)?.state,'previous');
 assert.equal(card(message)?.canSupport,false);
 assert.equal(card(message)?.access?.route,'wallet');
 plan.previousEvents![0]!.sessionId=plan.id;
 assert.equal(card(message)?.access,undefined);
});

test('eligibility excludes closed gates, other nights, duplicate IDs, cancellation and another session',()=>{
 const {group,plan,actor}=reopened(), first=plan.options[0]!;
 const current=()=>outingComparison(group,plan,actor,'en',copy,now).options.map(o=>o.option.eventId);
 const expected=[plan.options[1]!.eventId];
 for(const patch of [{available:false},{eventStatus:'cancelled' as const},{startTime:'2026-12-27T20:00Z'},{lastEntryAt:new Date(now).toISOString()}]){
  plan.options[0]={...first,...patch};
  assert.deepEqual(current(),expected);
 }
 plan.options[0]=first;
 plan.options.push({...first,sessionId:actor});
 assert.deepEqual(current(),expected);
 plan.options.pop();
 plan.sessionId=group.id;
 plan.options[1]!.sessionId=group.id;
 assert.deepEqual(current(),expected);
});

test('offline and ordinary members cannot decide, selection expires with scope, round, revision or session',()=>{
 const {plan,group,actor}=reopened();
 const project=(offline=false)=>outingComparison(group,plan,actor,'ro',copy,now,offline);
 assert.equal(project().canDecide,false);
 plan.ownerId=actor;
 assert.equal(project(true).canDecide,false);
 assert.ok(project(true).options.every(o=>!o.canVote));
 const ballot=project();
 const {choice}=chooseProposal(ballot,ballot.options[0]!.key);
 assert.ok(confirmedSelection(ballot,choice));
 assert.equal(confirmedSelection({...ballot,revision:99},choice),undefined);
 plan.decisionRound=9;
 assert.equal(confirmedSelection(project(),choice),undefined);
 plan.decisionRound=2;
 plan.options[0]!.sessionId=actor;
 assert.equal(confirmedSelection(project(),choice),undefined);
 group.members=[];
 assert.equal(project().options.length,0);
});

test('explicit positive vote, removal and choice have separate payloads and never confirm attendance',async()=>{
 const {group,plan,actor}=reopened(Date.now());
 const first=plan.options[0]!;
 plan.ownerId=actor;
 first.sessionId=actor;
 plan.membershipId=group.membershipId=group.id;
 const sent:unknown[]=[];
 const state={groups:[group],readErrors:{},revoked:[]};
 const store={getSnapshot:()=>state,planAction:async (_g:string,_p:string,action:string,body:unknown)=>{sent.push([action,body]);return true}} as unknown as GroupsStore;
 const project=()=>outingComparison(group,plan,actor,'en',copy);
 const run=(action:'vote'|'choose',ballot=project())=>saveComparison(store,group.id,plan.id,actor,ballot,ballot.options[0]!.key,action);
 assert.equal(await run('vote'),undefined);
 first.reactions=[{userId:actor,answer:'yes'}];
 assert.equal(await run('vote'),undefined);
 assert.equal(await run('choose'),undefined);
 const common={eventId:first.eventId,revision:plan.revision};
 assert.deepEqual(sent,[['vote',{...common,answer:'yes'}],['vote',{...common,remove:true}],['choose',{...common,sessionId:actor,membershipId:group.id}]]);
 const stale=project();
 plan.revision=99;
 assert.equal(await run('choose',stale),'groups.responseContextChanged');
 assert.equal(sent.length,3);
 plan.chosenEventId=first.eventId;
 assert.equal(decisionState(plan,actor,{group}).current,undefined);
});

test('edge fades are smooth, bounded and transparent at rest or during overscroll',()=>{
 assert.equal(chatFadeHeight(76,81),82);
 assert.equal(chatFadeHeight(76),79);
 assert.deepEqual(chatFade(-1,-10),{top:0,bottom:0});
 assert.deepEqual(chatFade(0,0),{top:0,bottom:0});
 assert.deepEqual(chatFade(20,16),{top:.5,bottom:.5});
 assert.deepEqual(chatFade(40,32),{top:1,bottom:1});
 assert.deepEqual(chatFade(500,500),{top:1,bottom:1});
});
