import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {friendsAlerts,friendsHighlight,friendsPromptKey,isFriendsInboxEmpty,parseFriendsOutingPage,shouldOfferFriendsProposal,singleFriendsGroup,type FriendsOuting} from '../src/social/friendsOutings';
import {translate} from '../src/i18n/translate';
import {GroupsStore,type FriendGroup} from '../src/social/groups';
import type {OutingPlan,OutingsRequest} from '../src/outings/model';

const id=(n:number)=>`88888888-8888-4888-8888-${String(n).padStart(12,'0')}`;
const p:OutingPlan={id:id(20),groupId:id(1),ownerId:id(2),title:'Friday',status:'accepted',revision:1,city:'Bucuresti',
  expiresAt:'2030-07-06T04:00:00Z',outingDate:'2030-07-05',members:[],options:[]};
const g:FriendGroup={id:id(1),name:'Friends',ownerId:id(2),status:'accepted',revision:1,lastSeq:0,visibleAfterSeq:0,
  unread:0,muted:false,preview:'',members:[],outings:[p],outingsHasMore:false};
const item:FriendsOuting={groupId:g.id,outingId:p.id,groupName:g.name,members:[{userId:id(2),username:'Ana',status:'accepted'}],
  outingDate:p.outingDate!,endsAt:p.expiresAt,stage:'choosing'};

test('Friends uses a single proposal, stacked previews and the full count without confusing plans',()=>{
  const first={title:'One',imageUrl:'one.jpg',startTime:'2030-07-05T19:00:00Z'};
  const second={title:'Two',startTime:'2030-07-05T20:00:00Z'};
  const page=(proposalCount:number,proposals:unknown)=>parseFriendsOutingPage({items:[{...item,proposalCount,proposals}],hasMore:false}).items[0]!;
  const render=(input:FriendsOuting)=>friendsHighlight(input,id(1),'en',(key,values)=>translate('en',key,values));
  assert.deepEqual(render(item).covers,[]);
  const single=render(page(1,[first]));
  assert.equal(single.title,first.title);
  assert.equal(single.action,'Proposed');
  assert.deepEqual(single.covers,['one.jpg']);
  const many=render(page(6,[first,second]));
  assert.equal(many.title,'Where to?');
  assert.ok(many.groupLine.includes(many.date));
  assert.match(many.action,/6/);
  assert.deepEqual(many.covers,['one.jpg',undefined]);
  assert.deepEqual(render(page(2,undefined)).covers,[undefined,undefined]);
  assert.throws(()=>page(2,[first,second,first]));
  assert.throws(()=>page(1,[first,second]));
  assert.throws(()=>page(1,[{...first,imageUrl:false}]));
});

test('one accepted group requires a successful and complete inbox independent of the number of outings',()=>{
  const inbox={groups:[g],hasLoadedList:true,groupsHasMore:false,listError:null};
  assert.equal(singleFriendsGroup(inbox)?.id,g.id);
  for(const partial of [{groupsHasMore:true},{groupsHasMore:undefined},{groupsLoadingMore:true},{listError:'retry'},
    {hasLoadedList:false},{groups:[g,g]},{groups:[{...g,status:'pending' as const}]}]){
    assert.equal(singleFriendsGroup({...inbox,...partial}),undefined);
  }
});

test('Friends shows only confirmed participation and personal access in the active destination',()=>{
  const chosen:FriendsOuting={...item,stage:'upcoming',city:'Brașov',location:'Venue',confirmedCount:1,
    destination:{title:'Night',startTime:'2030-07-05T22:00:00Z'},myTicketState:'valid'};
  for(const lang of ['ro','en'] as const){
    const render=(input:FriendsOuting)=>friendsHighlight(input,id(1),lang,(key,values)=>translate(lang,key,values));
    const active=render(chosen);
    assert.equal(active.venue,'Venue · Brașov');
    assert.match(active.date,/01:00/);
    assert.equal(active.ticket,lang==='ro'?'Ai bilet':'You have a ticket');
    assert.ok(active.label.includes(active.ticket));
    assert.equal(render({...chosen,myTicketState:'used'}).ticket,'');
    assert.equal(render({...item,myTicketState:'valid'}).ticket,'');
    const comparing=render({...item,proposalCount:2});
    assert.equal(comparing.action,lang==='ro'?'2 propuneri':'2 suggestions');
    assert.ok(comparing.label.includes(lang==='ro'?'2 idei · Compară':'2 ideas · Compare'));
  }
  for(const invalid of [{confirmedCount:2},{proposalCount:-1},{location:42},{myTicketState:'invalid'}]){
    assert.throws(()=>parseFriendsOutingPage({items:[{...chosen,...invalid}],hasMore:false}));
  }
});

test('a summary never accepts pending member photos, undated entries or a cancelled photo',()=>{
  assert.deepEqual(parseFriendsOutingPage({items:[item],hasMore:false}).items,[item]);
  assert.throws(()=>parseFriendsOutingPage({items:[{...item,members:[{...item.members[0],status:'pending'}]}],hasMore:false}));
  assert.throws(()=>parseFriendsOutingPage({items:[{...item,outingDate:''}],hasMore:false}));
  assert.throws(()=>parseFriendsOutingPage({items:[{...item,stage:'replace_destination',destination:{title:'Cancelled',startTime:'2030-07-05T22:00:00Z'}}],hasMore:false}));
});

test('Friends uses the server clock, keeps the gate independent, and only shows confirmed people',()=>{
  const live:FriendsOuting={...item,stage:'ongoing',phase:'ongoing',lastEntryAt:'2030-07-06T01:00:00Z',
    destination:{title:'Night',startTime:'2030-07-05T22:00:00Z'},confirmedCount:1,
    confirmedMembers:item.members,needsReconfirmation:true,hasConflict:true,myTicketState:'offered'};
  const render=(at:string,override:Partial<FriendsOuting>={})=>friendsHighlight({...live,...override},id(1),'en',
    (key,values)=>translate('en',key,values),Date.parse(at));
  const at='2030-07-06T00:00:00Z', result=render(at);
  assert.equal(result.date,'Now · until 07:00');
  assert.equal(result.action,'Schedule changed');
  assert.equal(result.ticket,'Ticket offered');
  assert.match(result.label,/Overlaps another outing/);
  assert.deepEqual(result.avatars,item.members);
  assert.deepEqual(render(at,{confirmedMembers:undefined}).avatars,[]);
  assert.equal(render(live.lastEntryAt!).date,'Now · entry closed');
  assert.equal(render(at,{stale:true}).date,'Offline · updating');
  assert.equal(render(at,{stage:'upcoming'}).live,false);
  assert.equal(render(live.endsAt).live,false);
  assert.equal(render(at,{stage:'choosing',destination:undefined,decisionAt:at,proposalCount:0}).propose,false);
  for(const invalid of [{confirmedMembers:[{...item.members[0],userId:id(7)}]}, {confirmedMembers:[]},
    {confirmedMembers:[{...item.members[0],status:'pending'}]}, {lastEntryAt:'invalid'}, {eligibleProposalCount:-1},
    {destinationStatus:'unavailable'}]) {
    assert.throws(()=>parseFriendsOutingPage({items:[{...live,...invalid}],hasMore:false}));
  }
});

test('private alerts use a distinct personal route per type and avoid duplicate occurrences',()=>{
  const alert={groupId:g.id,outingId:p.id,eventId:id(30),kind:'payment'};
  assert.deepEqual(friendsAlerts([alert,{...alert,groupId:id(2)}, {...alert,kind:'changed'},
    {...alert,kind:'changed',sessionId:id(3)}]).map(a=>a.orders),[true,false,false]);
  assert.throws(()=>parseFriendsOutingPage({items:[],hasMore:false,alerts:[{...alert,sessionId:'invalid'}]}));
});

test('a changing ordering version cannot concatenate two Friends windows',async()=>{
  let version='one';
  const request:OutingsRequest=async<T>(path:string)=>{
    const later=path.includes('offset=');
    return {snapshotVersion:later?'two':version,items:[later?{...item,outingId:id(31)}:item],hasMore:!later} as T;
  };
  const store=new GroupsStore(request,()=>true,()=>id(99));
  await store.loadFriendsOutings();
  await store.loadMoreFriendsOutings();
  assert.deepEqual(store.getSnapshot().friendsSummary.items,[item]);
  assert.equal(store.getSnapshot().friendsSummary.hasMore,true);
  version='two';
  await store.loadMoreFriendsOutings();
  assert.equal(store.getSnapshot().friendsSummary.items.length,2);
  assert.equal(store.getSnapshot().friendsSummary.hasMore,false);
});

test('the prompt requires confirmed empty outings, one or two groups and an accepted target',()=>{
  assert.equal(shouldOfferFriendsProposal(1,1,true,false,false),true);
  assert.equal(shouldOfferFriendsProposal(2,1,true,false,false),true);
  for(const [count,eligible,confirmed,hasOuting,dismissed] of [
    [0,0,true,false,false],[2,0,true,false,false],[3,3,true,false,false],
    [1,1,false,false,false],[1,1,true,true,false],[1,1,true,false,true],
  ] as const)assert.equal(shouldOfferFriendsProposal(count,eligible,confirmed,hasOuting,dismissed),false);
  assert.notEqual(friendsPromptKey(id(2)),friendsPromptKey(id(3)));
});

test('only a successful, complete zero-group inbox shows onboarding',()=>{
  assert.equal(isFriendsInboxEmpty(0,true,false,null,false),true);
  assert.equal(isFriendsInboxEmpty(0,false,false,null,false),false);
  assert.equal(isFriendsInboxEmpty(0,true,false,'groups.listLoadFailed',false),false);
  assert.equal(isFriendsInboxEmpty(0,true,true,null,false),false);
  assert.equal(isFriendsInboxEmpty(0,true,false,null,true),false);
  assert.equal(isFriendsInboxEmpty(1,true,false,null,false),false);
});

test('summary is independent of inbox pages, retains data on a temporary failure and clears on access loss', async()=>{
  let mode='ok';const calls:string[]=[];
  const request:OutingsRequest=async<T>(path:string)=>{
    calls.push(path);
    if(path==='/outings/groups')return [] as T;
    if(mode==='network')throw {status:503};
    if(mode==='revoked')throw {status:403};
    return {items:[item],hasMore:false} as T;
  };
  const store=new GroupsStore(request,()=>true,()=>id(99));
  await Promise.all([store.load(),store.loadFriendsOutings()]);
  assert.equal(store.getSnapshot().groups.length,0);
  assert.deepEqual(store.getSnapshot().friendsSummary.items,[item]);
  assert.deepEqual(calls.sort(),['/outings/friends-summary','/outings/groups']);
  mode='network';await store.loadFriendsOutings();
  assert.equal(store.getSnapshot().friendsSummary.error,true);
  assert.deepEqual(store.getSnapshot().friendsSummary.items,[item]);
  mode='revoked';await store.loadFriendsOutings();
  assert.deepEqual(store.getSnapshot().friendsSummary.items,[]);
  assert.equal(store.getSnapshot().friendsSummary.loaded,false);
});

test('explicit proposal reuses a plan and adds only an event not already present', async()=>{
  let existing=p;const mutations:string[]=[];
  const event={eventId:id(30),title:'After dark',location:'Club',startTime:'2030-07-05T22:00:00Z',available:true};
  const request:OutingsRequest=async<T>(path:string,method:string)=>{
    if(method==='POST'){
      mutations.push(path);
      if(path.endsWith('/proposals')){existing={...existing,options:[event]};return {ok:true} as T}
      return existing as T;
    }
    if(path.includes('/messages'))return {items:[],hasMore:false,revision:1} as T;
    return {...g,outings:[existing]} as T;
  };
  const store=new GroupsStore(request,()=>true,()=>id(99));
  assert.equal(mutations.length,0);
  assert.equal((await store.proposeFriendsEvent(g.id,event.eventId))?.id,p.id);
  assert.equal((await store.proposeFriendsEvent(g.id,event.eventId))?.id,p.id);
  assert.deepEqual(mutations,['/outings/groups/'+g.id+'/outings','/outings/plans/'+p.id+'/proposals','/outings/groups/'+g.id+'/outings']);
});
