import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {chatEventCard} from '@packages/app-core/social/chatEventCard';
import {GroupsStore} from '@packages/app-core/social/groups';
import type {OutingsRequest} from '@packages/app-core/outings/model';
import {colors,tokens} from '../src/ui/theme';
const {find,hooks,modules,deferred,settle}=require('../../pulse-app/scripts/helpers/qaHarness.cjs');
const id=(value:number)=>'00000000-0000-4000-8000-'+String(value).padStart(12,'0');

// Exercise the real reference component and shared association rules. The
// child poll/material renderers are stubs; this is not a UIKit visual test.
function fixture(){
 const day=new Date(Date.now()+72*3600000).toISOString().slice(0,10),next=new Date(Date.now()+96*3600000).toISOString().slice(0,10);
 const h=hooks(),event={id:id(10),title:'Reference night',city:'București',location:'Venue',startTime:day+'T20:00:00Z',endTime:next+'T04:00:00Z',status:'published',imageUrl:'https://example.invalid/poster.webp'};
 const actor=id(2),plan:any={id:id(30),groupId:id(20),title:'Our night',ownerId:id(1),city:event.city,status:'accepted',outingDate:day,candidateDates:[],lifecycle:'choosing_event',expiresAt:'2099-11-22T20:00:00Z',decisionRound:1,revision:1,members:[{userId:id(1),status:'accepted',attendance:'unanswered'},{userId:actor,status:'accepted',attendance:'unanswered'}],options:[{eventId:event.id,title:event.title,startTime:event.startTime,endTime:event.endTime,city:event.city,imageUrl:event.imageUrl,location:event.location,available:true,reactions:[]}]};
 const group:any={id:id(20),ownerId:id(1),status:'accepted',members:plan.members,outings:[plan]};
 const message:any={id:id(109),seq:1,senderId:id(1),username:'Original author',kind:'event',createdAt:'2026-11-15T21:00:00Z',content:'',event};
 const writes:any[]=[],loads:any[]=[],navigation:any[]=[];
 let createResult:any=plan;
 const store:any={proposeFriendsEvent:async(...args:any[])=>{writes.push(['create',...args]);return createResult},planAction:async(...args:any[])=>{writes.push(['action',...args]);return plan},loadPlan:async(...args:any[])=>{loads.push(args);return null},getSnapshot:()=>({error:null,readErrors:{}})};
 const mocks={react:h.react,
  'react-native-reanimated':{default:{View:'AnimatedView'},LinearTransition:{duration:()=>({reduceMotion:()=>({})})},ReduceMotion:{System:'system'}},
  'expo-linear-gradient':{LinearGradient:'LinearGradient'},'../ui/common':{EventImage:'EventImage'},'../ui/ActionButton':{ActionButton:'ActionButton'},
  './GroupGlassControls':{GroupGlassButton:'GroupGlassButton'},'./GroupActionSheet':{GroupActionSheet:'GroupActionSheet'},'./groupStyles':{groupStyles:{}},
  '@packages/app-core/social/chatEventCard':{chatEventCard},'react-native':{View:'View',Platform:{OS:'web'},StyleSheet:{create:(value:any)=>value}},'lucide-react-native':{ChevronRight:'ChevronRight'},'../usePreferences':{usePreferences:()=>({language:'en',copy:(key:string)=>key})},'../ui/Text':{Text:'Text'},'../ui/theme':{colors,tokens},'../outings/OutingPrimitives':{OutingPressable:'OutingPressable'},'./GroupContent':{EventPreview:'EventPreview'},'./GroupOutingCard':{AttendanceResponse:'AttendanceResponse',EventPreference:'EventPreference'}};
 const component=modules(mocks).load(path.resolve(__dirname,'../src/groups/GroupEventReference.tsx')).GroupEventReference;
 let props:any={message,group,actor,busy:false,store,onEvent:(value:string)=>navigation.push(['event',value]),onOuting:(value:string)=>navigation.push(['outing',value])};
 const render=(changes:any={})=>{props={...props,...changes};return h.render(()=>component(props))};
 const bind=(changes:any={})=>{Object.assign(message,{outingId:plan.id,referenceMessageId:message.id},changes)};
 return {h,event,actor,plan,group,message,writes,loads,navigation,store,render,bind,setCreateResult:(value:any)=>{createResult=value}};
}

test('a raw share stays independent even if another outing already contains the same event',async()=>{
 const f=fixture(),tree=f.render(),preview=find(tree,(n:any)=>n.props?.testID==='group-shared-preview-'+f.message.id);
 assert.equal(tree.props.dataSet.referenceState,'shared');assert.ok(preview);
 assert.ok(find(tree,(n:any)=>n.props?.testID==='group-create-outing'));
 assert.equal(f.writes.length,0);assert.equal(f.loads.length,0);
 preview.props.onPress();assert.deepEqual(f.navigation,[['event',f.event.id]]);
});

test('an in-flight proposal does not disable the next source card or place its error in the conversation',async()=>{
 const first=fixture(),second=fixture();
 second.message.id=id(208);second.event.id=id(211);
 const pending=deferred(),other=deferred(),requests:string[]=[];
 const members=first.group.members.map((m:{userId:string})=>({...m,username:'Member'}));
 const plan={...second.plan,status:'accepted',members,options:[{...second.plan.options[0],eventId:second.event.id}]};
 const group={...first.group,members,name:'Group',revision:1,joinedAt:'2026-11-15T18:00:00Z',visibleAfterSeq:0,lastSeq:0,unread:0,muted:false,outings:[]};
 const request:OutingsRequest=async(path,method,body)=>{
  if(method==='POST'){
   requests.push((body as {sourceMessageId:string}).sourceMessageId);
   return requests.length===1?pending.promise:other.promise;
  }
  return (path.endsWith('/messages')?{items:[],hasMore:false}:group) as any;
 };
 const store=new GroupsStore(request,()=>true,()=>id(700));
 await store.load(group.id);
 const draw=(card:ReturnType<typeof fixture>)=>card.render({store,busy:store.getSnapshot().busy});
 const button=(card:ReturnType<typeof fixture>)=>find(draw(card),(node:any)=>node.props?.testID==='group-create-outing');
 button(first).props.onPress();
 assert.equal(button(first).props.disabled,true);
 assert.equal(button(second).props.disabled,false);
 button(second).props.onPress();
 assert.equal(button(second).props.disabled,true);
 pending.reject(new Error('offline'));
 await settle();
 assert.deepEqual(requests,[first.message.id,second.message.id]);
 assert.ok(find(draw(first),(node:any)=>node.props?.accessibilityRole==='alert'));
 assert.equal(find(draw(second),(node:any)=>node.props?.accessibilityRole==='alert'),undefined);
 assert.equal(store.getSnapshot().error,null);
 other.resolve(plan);await settle();
 assert.equal(button(second).props.disabled,false);
 assert.equal(find(draw(second),(node:any)=>node.props?.accessibilityRole==='alert'),undefined);
 first.h.unmount();second.h.unmount();
});

test('proposing passes the source message and performs no automatic navigation or attendance',async()=>{
 const f=fixture(),pending=deferred();f.setCreateResult(pending.promise);
 const action=find(f.render(),(n:any)=>n.props?.testID==='group-create-outing');
 action.props.onPress();action.props.onPress();
 assert.equal(f.writes.length,1,'Rapid repeated taps do not create duplicate attempts');
 assert.equal(f.writes[0][2],f.event.id);assert.equal(f.writes[0][5],f.message.id);
 assert.equal(f.navigation.length,0);
 pending.resolve(f.plan);await settle();
 assert.equal(f.writes.length,1);assert.equal(f.navigation.length,0);
 assert.equal(f.plan.members.every((member:any)=>member.attendance==='unanswered'),true);
});

test('source binding selects exactly the stated outing when the same event occurs in multiple outings',async()=>{
 const f=fixture(),other={...f.plan,id:id(31),decisionRound:7,chosenEventId:f.event.id,lifecycle:'chosen'};
 f.group.outings=[f.plan,other];f.bind({outingId:other.id});
 const tree=f.render(),response=find(tree,(n:any)=>n.type==='AttendanceResponse');
 assert.ok(response);assert.equal(response.props.plan.id,other.id);assert.equal(response.props.plan.decisionRound,7);
 assert.equal(tree.props.dataSet.referenceState,'chosen');
 find(tree,(n:any)=>n.props?.testID==='group-reference-members').props.onPress();assert.deepEqual(f.navigation,[['outing',other.id]]);
 await response.props.onRespond('yes');
 assert.equal(f.writes[0][2],other.id);assert.equal(f.writes[0][4].decisionRound,7);
 assert.equal(f.writes[0][4].answer,'yes');
});

test('canonical reference changes in place from comparison to attendance without modifying its source metadata',async()=>{
 const f=fixture();f.bind();
 const original={id:f.message.id,senderId:f.message.senderId,createdAt:f.message.createdAt};
 let tree=f.render(),preference=find(tree,(n:any)=>n.type==='EventPreference');
 assert.ok(preference);assert.equal(tree.props.dataSet.referenceState,'comparing');
 await preference.props.onToggle(true);
 assert.equal(f.writes[0][3],'vote');assert.equal(f.writes[0][4].eventId,f.event.id);
 f.plan.chosenEventId=f.event.id;f.plan.lifecycle='chosen';f.plan.decisionRound=2;
 tree=f.render();assert.ok(find(tree,(n:any)=>n.type==='AttendanceResponse'));assert.equal(find(tree,(n:any)=>n.type==='EventPreference'),undefined);
 assert.deepEqual({id:f.message.id,senderId:f.message.senderId,createdAt:f.message.createdAt},original);
 assert.equal(tree.props.testID,'group-event-reference-'+original.id);
 assert.equal(f.writes.length,1,'Rendering the new decision must not synthesize attendance');
});

test('noncanonical updates, invalid destinations and closed outings never show a full interactive reference',()=>{
 for(const variant of ['update','unavailable','cancelled','completed','alternative']){
  const f=fixture();f.bind();
  if(variant==='update')f.message.referenceMessageId=id(108);
  if(variant==='unavailable')f.plan.options[0].available=false;
  if(['cancelled','completed'].includes(variant))f.plan.lifecycle=variant;
  if(variant==='alternative')f.plan.chosenEventId=id(11);
  const tree=f.render();
  // A stopped group outing explains that the underlying event may still run.
  // Its full photo must not reactivate attendance, voting or a purchase.
  assert.equal(!!find(tree,(n:any)=>n.type==='AnimatedView'),variant==='cancelled',variant);
  assert.equal(find(tree,(n:any)=>n.props?.testID==='group-create-outing'),undefined,variant);
  assert.equal(find(tree,(n:any)=>['AttendanceResponse','EventPreference'].includes(n.type)),undefined,variant);
  assert.equal(f.writes.length,0);
 }
});

test('an older explicit reference hydrates its own missing outing instead of borrowing another matching event',()=>{
 const f=fixture();f.bind({outingId:id(77)});
 const tree=f.render();
 assert.equal(tree.props.dataSet.referenceState,'loading');assert.deepEqual(f.loads,[[f.group.id,id(77)]]);
 assert.equal(find(tree,(n:any)=>n.type==='AnimatedView')?'chat':'message','chat','The source photo keeps its geometry while the outing loads');
 assert.equal(find(tree,(n:any)=>['AttendanceResponse','EventPreference'].includes(n.type)),undefined);
 find(tree,(n:any)=>n.props?.testID==='group-shared-preview-'+f.message.id).props.onPress();assert.deepEqual(f.navigation,[['event',f.event.id]]);
 assert.equal(f.writes.length,0);
});

test('removing the proposed event after hydration shows its historical reference without active controls',()=>{
 const f=fixture();f.bind();f.plan.options=[];
 const tree=f.render();
 assert.equal(tree.props.dataSet.referenceState,'unavailable');
 assert.equal(find(tree,(n:any)=>n.type==='AnimatedView')?'chat':'message','message');
 assert.equal(find(tree,(n:any)=>['AttendanceResponse','EventPreference'].includes(n.type)),undefined);
 assert.equal(f.loads.length,0);
});

test('adding a missing alternative to a reused outing retains the same explicit source ID',async()=>{
 const f=fixture(),plan={...f.plan,members:f.plan.members.map((m:any)=>({...m,username:'QA'})),options:[]},calls:any[]=[];
 const store=new GroupsStore(async(path,method,body)=>{
  if(method==='POST'){calls.push({path,body});return plan}
  return {...f.group,revision:1,unread:0,lastSeq:0,visibleAfterSeq:0,name:'QA',muted:false,members:f.group.members.map((m:any)=>({...m,username:'QA'})),outings:[]} as any;
 },()=>true,()=>id(700));
 await store.proposeFriendsEvent(f.group.id,f.event.id,plan.outingDate,undefined,f.message.id);
 assert.equal(calls.length,2);
 assert.ok(calls[1].path.endsWith('/proposals'));
 assert.equal(calls[1].body.sourceMessageId,f.message.id);
 assert.equal(calls[1].body.revision,plan.revision);
});
