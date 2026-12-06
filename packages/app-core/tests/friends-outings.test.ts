import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {friendsPromptKey,isFriendsInboxEmpty,parseFriendsOutingPage,shouldOfferFriendsProposal,type FriendsOuting} from '../src/social/friendsOutings';
import {GroupsStore,type FriendGroup} from '../src/social/groups';
import type {OutingPlan,OutingsRequest} from '../src/outings/model';

const id=(n:number)=>`88888888-8888-4888-8888-${String(n).padStart(12,'0')}`;
const p:OutingPlan={id:id(20),groupId:id(1),ownerId:id(2),title:'Friday',status:'accepted',revision:1,city:'Bucuresti',
  expiresAt:'2030-07-06T04:00:00Z',outingDate:'2030-07-05',members:[],options:[]};
const g:FriendGroup={id:id(1),name:'Friends',ownerId:id(2),status:'accepted',revision:1,lastSeq:0,visibleAfterSeq:0,
  unread:0,muted:false,preview:'',members:[],outings:[p],outingsHasMore:false};
const item:FriendsOuting={groupId:g.id,outingId:p.id,groupName:g.name,members:[{userId:id(2),username:'Ana',status:'accepted'}],
  outingDate:p.outingDate!,endsAt:p.expiresAt,stage:'choosing'};

test('a summary never accepts pending member photos, undated entries or a cancelled photo',()=>{
  assert.deepEqual(parseFriendsOutingPage({items:[item],hasMore:false}).items,[item]);
  assert.throws(()=>parseFriendsOutingPage({items:[{...item,members:[{...item.members[0],status:'pending'}]}],hasMore:false}));
  assert.throws(()=>parseFriendsOutingPage({items:[{...item,outingDate:''}],hasMore:false}));
  assert.throws(()=>parseFriendsOutingPage({items:[{...item,stage:'replace_destination',destination:{title:'Cancelled',startTime:'2030-07-05T22:00:00Z'}}],hasMore:false}));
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
