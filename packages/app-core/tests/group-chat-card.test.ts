import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {translate} from '../src/i18n/translate';
import {chatEventCard} from '../src/social/chatEventCard';
import {visibleGroupRows,groupChatUpdate,groupOutingPredecessors} from '../src/social/groupPresentation';
import {GroupsStore,groupTicketReadiness} from '../src/social/groups';
const {chatCase,expected}=createRequire(import.meta.url)('./fixtures/groupChatCases.cjs');
const now=Date.parse('2026-12-22T18:00Z');
const copy=(key:string,values?:Record<string,string|number>)=>translate('en',key,values);
const project=(data:ReturnType<typeof chatCase>)=>chatEventCard({...data,language:'en',timeZone:'Europe/Bucharest',copy});
for(const [index,[control,access,extra]] of expected.entries()){
 const number=index+1;
 test('Chat A '+number+' · '+control+' / '+(access??'no private link'),()=>{
  const data=chatCase(number,now);
  const original=JSON.stringify(data);
  const card=project(data);
  if(number===2){
   const rows=visibleGroupRows(data.messages,data.group.outings,new Map(),'en',copy);
   assert.equal(rows.length,1);
   assert.equal(rows[0]?.kind,'updates');
   assert.ok(groupChatUpdate(data.messages,new Map(),'en',copy)?.summary);
   return;
  }
  assert.equal(!!card,number!==41);
  assert.equal(card?.access?.route??null,access);
  assert.equal(!!card?.canRespond,control==='answer');
  assert.equal(!!card?.canSupport,control==='vote');
  assert.equal(!!card?.propose,control==='idea');
  if(extra&&number!==41)assert.ok([card?.location,card?.restriction,card?.notice,card?.propose,card?.access?.label].join(' ').includes(extra),extra);
  if(number!==1)assert.ok(!card?.notice.includes('Still coming?'));
  if(number===1)assert.equal(card?.oldTime,'21:00');
  if(number===3)assert.equal(card?.alternative,true);
  if(number===4)assert.equal(card?.location,'New venue QA');
  if(number===5)assert.equal(card?.canMove,true);
  if(number===8)assert.deepEqual(card?.nights.map(n=>n.date),['2026-12-25','2026-12-26']);
  if(number===10)assert.equal(card?.canChoose,false);
  if(number===11)assert.ok(card?.matching?.chosenEventId);
  if(number===13||number===14)assert.equal(card?.answer,undefined);
  if(number===15||number===18)assert.equal(card?.answer,'yes');
  if(number===16)assert.equal(card?.answer,'no');
  assert.equal(JSON.stringify(data),original);
 });
}
test('permissions, private order, receipt and current membership precede any payment',()=>{
 const sample=chatCase(27,now),plan=sample.group.outings[0];
 plan.members[0].ticketState='valid';
 assert.equal(project(sample)?.access?.route,'wallet');
 plan.membershipId='a previous cycle';
 const invalid=project(sample);
 assert.ok(!invalid?.canRespond&&!invalid?.access);
 assert.equal(project({...sample,actor:'not a group member'}),undefined);
 sample.group.visibleAfterSeq=sample.message.seq;
 assert.equal(project(sample),undefined);
});
test('outing moves include both calendar dates, even at the start of loaded history',t=>{
 t.mock.timers.enable({apis:['Date'],now});
 const {message}=chatCase(2,now);
 const previous={...message,outingContext:{...message.outingContext,outingDate:'2026-12-19'}};
 const moved={...message,seq:2,username:'Franco',outingContext:{...message.outingContext,previousDate:'2026-12-19',outingDate:'2026-12-23'}};
 for(const history of [groupOutingPredecessors([previous,moved]),new Map()]){
  const en=groupChatUpdate([moved],history,'en',copy);
  assert.equal(en?.summary,'Franco moved the outing from Saturday, 19 December to Wednesday, 23 December.');
  assert.equal(en?.emphasis,'Wednesday, 23 December');
  const ro=groupChatUpdate([moved],history,'ro',(key,values)=>translate('ro',key,values));
  assert.equal(ro?.summary,'Franco a mutat ieșirea de sâmbătă, 19 decembrie pe miercuri, 23 decembrie.');
 }
 const nextYear={...moved,outingContext:{...moved.outingContext,previousDate:'2026-12-31',outingDate:'2027-01-01'}};
 assert.equal(groupChatUpdate([nextYear],new Map(),'en',copy)?.summary,
  'Franco moved the outing from Thursday, 31 December 2026 to Friday, 1 January 2027.');
 const unknown={...moved,outingContext:{...moved.outingContext,previousDate:undefined}};
 assert.doesNotMatch(groupChatUpdate([unknown],new Map(),'en',copy)?.summary??'',/moved the outing from/);
});
test('a change reversed within the same round has no visible audit row',()=>{
 const sample=chatCase(2,now),first=sample.message;
 const next={...first,id:'next',seq:2,outingContext:{...first.outingContext,outingDate:'2026-12-26'}};
 const reverted={...first,id:'last',seq:3};
 assert.equal(groupChatUpdate([next,reverted],groupOutingPredecessors([first,next,reverted]),'en',copy),undefined);
});
test('one projection for optimistic answer, head count and rollback',async()=>{
 const sample=chatCase(14,now),group=sample.group;
 const store=new GroupsStore(async()=>[group] as never,()=>true,()=>sample.message.id);
 await store.load();
 const owner={};
 store.previewAttendance(group,group.outings[0],sample.actor,'yes',owner);
 const current=()=>store.getSnapshot().groups[0]!.outings[0]!;
 assert.equal(current().confirmedCount,1);
 assert.equal(current().readyCount,1);
 assert.equal(current().members[0]?.attendance,'yes');
 store.previewAttendance(group,group.outings[0],sample.actor,'no',owner);
 assert.equal(current().confirmedCount,0);
 store.previewAttendance(group,group.outings[0],sample.actor,undefined,owner);
 assert.equal(current().members[0]?.attendance,'unanswered');
});
for(const committed of [false,true])test('double tap and timeout '+(committed?'after':'before')+' commit use one source and stable key',async()=>{
 const sample=chatCase(7,now),saved=chatCase(13,now);
 let published=false;
 const keys:string[]=[];
 const store=new GroupsStore(async(path:string,method:string,body:any)=>{
  if(path.endsWith('/outings')&&method==='POST'){
   assert.equal(body.sourceMessageId,sample.message.id);
   keys.push(body.requestId);
   if(keys.length===1){published=committed;throw Error('response lost')}
   published=true;return saved.group.outings[0];
  }
  const state=published?saved:sample;
  if(path.includes('/messages'))return {items:state.messages,hasMore:false,revision:state.group.revision};
  return path==='/outings/groups'?[state.group]:state.group;
 },()=>true,()=>String(Math.random()));
 await store.load(sample.group.id);
 const send=()=>store.proposeFriendsEvent(sample.group.id,sample.event.id,'2026-12-25',undefined,sample.message.id);
 const first=send();
 assert.equal(first,send());
 if(!committed){await assert.rejects(first);assert.equal((await send())?.id,saved.group.outings[0].id)}
 else assert.equal((await first)?.id,saved.group.outings[0].id);
 assert.equal(keys.length,committed?1:2);
 assert.equal(new Set(keys).size,1);
});


test('a ticket for one previous choice cannot leak onto other sessions or a new choice',()=>{
 const data=chatCase(40,now);
 const plan=data.group.outings[0],prior=plan.previousEvents[0];
 plan.destinationChange={location:'Next venue',startTime:'2026-12-29T22:00Z'};
 assert.ok(project(data)?.previousMeta?.includes('Venue QA'));
 assert.ok(!project(data)?.previousMeta?.includes('Next venue'));
 assert.equal(project(data)?.access?.route,'wallet');
 prior.sessionId='another-night';
 assert.equal(project(data)?.access,undefined);
 data.message.outingContext.sessionId=prior.sessionId;
 assert.equal(project(data)?.access?.route,'wallet');
 prior.hasTicket=false;
 plan.previousEvents.push({...prior,hasTicket:true,eventId:plan.chosenEventId});
 assert.equal(project(data)?.access,undefined);
 plan.options=plan.options.slice(1);
 assert.equal(project(data)?.state,'previous');
 data.event.status='cancelled';
 assert.equal(project(data)?.state,'event-cancelled');
 assert.equal(project(data)?.primary,true);
 assert.equal(project(data)?.canRespond,false);
});

test('only an overlapping confirmed outing for the viewer creates a private hint',()=>{
 const {actor,group}=chatCase(13,now);
 const plan=group.outings[0],other=structuredClone(plan);
 other.id='other';
 group.outings.push(other);
 const hint=()=>groupTicketReadiness(plan,actor,'ready',[group],now).scheduleConflict;
 other.members[0].attendance='yes';
 assert.equal(hint(),false,'same event across two groups');
 other.chosenEventId=other.options[0].eventId='another-event';
 assert.equal(hint(),true);
 other.members[0].attendance='unanswered';
 other.members[1].attendance='yes';
 assert.equal(hint(),false);
 other.members[0].attendance='yes';
 other.options[0].startTime=plan.options[0].endTime;
 other.options[0].endTime=new Date(Date.parse(other.options[0].startTime)+3600000).toISOString();
 assert.equal(hint(),false,'touching time boundaries do not overlap');
});
