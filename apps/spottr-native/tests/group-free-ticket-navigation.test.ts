import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import * as experience from '@packages/app-core/outings/experience';
const {hooks,modules,find,settle,deferred}=require('../../pulse-app/scripts/helpers/qaHarness.cjs');

function recipients(os:string,review?:'friend'|'sold-out'){
 const h=hooks(),actions:any[]=[],navigated:any[]=[],requests:any[]=[],invalidated:any[]=[],reply=deferred();let closed=0,fail=false,waiting=false,token='isolated-token',failure:unknown=Error('failed'),reviews=0;
 const navigation={navigate:(...args:any[])=>navigated.push(args),dispatch:(action:any)=>actions.push(action)};
 const members=[{userId:'me',membershipId:'member-1',username:'Buyer',status:'accepted',hasTicket:false,ticketState:'none'},{userId:'friend',membershipId:'member-2',username:'Friend',status:'accepted',hasTicket:false,ticketState:'none'}],plan={id:'outing',membershipId:'member-1',revision:1,chosenEventId:'event',decisionRound:3,members,status:'accepted',options:[{eventId:"event",sessionId:review==="sold-out"?"B":undefined,available:true,title:"Fixture",startTime:"2099-12-01T22:00:00Z"}],expiresAt:'2099-12-02T03:00:00Z'};
 const event={id:'event',organizerId:'org',status:'published',startTime:'2099-12-01T22:00:00Z',endTime:plan.expiresAt,
  ticketTypes:[{id:'free',name:'Free',priceRon:0,capacity:10,ticketsSold:0,startSales:'2020-01-01T00:00:00Z',endSales:'2099-12-01T21:59:00Z'}]};
 if(review==='sold-out'){
  // The festival started yesterday, but another transferable offer for night B remains.
  Object.assign(plan,{sessionId:'B'});
  Object.assign(event,{startTime:'2020-01-01T00:00:00Z',program:{sessions:[{id:'B',startTime:event.startTime}]}});
  Object.assign(event.ticketTypes[0]!,{sessionIds:['B']});
 }
 const reviewProps=review?{purchaseTarget:'friend',reviewCheckout:{ids:['friend'],tier:review==='sold-out'?'expired':'free'}}:{};
 const symbols=(...names:string[])=>Object.fromEntries(names.map(name=>[name,name]));
 const {PlanTicketRecipients}=modules({react:h.react,'react-native':{View:'View',Platform:{OS:os},StyleSheet:{create:(styles:object)=>styles,hairlineWidth:1}},'@react-navigation/native':{useNavigation:()=>navigation,CommonActions:{navigate:(name:string,params:any)=>({type:'NAVIGATE',payload:{name,params}})},StackActions:{popTo:(name:string,params:any)=>({type:'POP_TO',payload:{name,params}})}},'@tanstack/react-query':{useQuery:({enabled}:{enabled:boolean})=>enabled?{data:plan,refetch:async()=>({data:plan})}:{}},'expo-crypto':{randomUUID:()=> 'isolated-request'},'lucide-react-native':symbols('Check','ChevronRight','Clock','Ticket'),'@packages/app-core/outings/experience':experience,'@packages/app-core/outings/model':{parsePlans:(value:unknown)=>value},'@packages/app-core/social/groups':{groupTicketLabel:(state?:string)=> 'groups.ticket_'+(state??'unknown')},'@packages/app-core/checkout/ticketAvailability':{groupTicketOfferReason:()=>undefined,getTicketAvailability:()=> 'available',getRemainingTicketCapacity:()=>10},'@packages/app-core/checkout/totals':{checkoutTotals:()=>({total:0})},'@packages/app-core/events/serviceFee':{formatRon:()=> '0 lei'},'../data/queries':{useEvent:()=>({data:event,refetch:async()=>({data:event})}),queryClient:{invalidateQueries:(value:any)=>invalidated.push(value)}},'../auth/AuthProvider':{useAuth:()=>({user:{id:'me'},controller:{getToken:()=>token}}),accountApi:async(...args:any[])=>{requests.push(args);if(waiting)await reply.promise;if(fail)throw failure;return {orderId:'order'}}},'../groups/GroupActionSheet':symbols('GroupActionSheet'),'../groups/GroupContent':symbols('EventPreview'),'../ui/common':symbols('EventImage'),'@packages/app-core/social/groupPresentation':{groupEventDate:()=> '16 Nov'},'../ui/AppSheet':symbols('AppSheet'),'../ui/AppSheetScrollView':symbols('AppSheetScrollView'),'../ui/Text':symbols('Text'),'../usePreferences':{usePreferences:()=>({copy:(key:string)=>key})},'../dashboard/DashboardDropdown':symbols('DashboardDropdown'),'./OutingPrimitives':symbols('MemberAvatar','OutingPressable','OutingAction'),'./outingsStyles':{o:{}},'../ui/theme':{colors:{},tokens:{radius:{field:12}}}}).load(path.resolve(__dirname,'../src/outings/PlanTicketRecipients.tsx'));
 // The real sheet places its footer outside the scrolling children. Include
 // that separate slot in test traversal without executing a native sheet.
 const draw=()=>{const tree=h.render(()=>PlanTicketRecipients({plan,actor:'me',...reviewProps,onClose:()=>closed++,onReviewSelection:()=>reviews++}));return {...tree,props:{...tree.props,children:[tree.props.children,tree.props.footer]}}};draw();
 const dismiss=()=>{const tree=draw(),sheet=find(tree,(n:any)=>n.props?.testID==='group-recipient-sheet');assert.equal(sheet.props.closing,true);assert.equal(closed,0);assert.deepEqual(navigated,[]);assert.deepEqual(actions,[]);sheet.props.onDismiss();sheet.props.onDismiss();};
 return {h,draw,dismiss,actions,navigated,requests,invalidated,members,reply,get closed(){return closed},get reviews(){return reviews},fail:(cause:unknown=Error('failed'))=>{fail=true;failure=cause},delay:()=>{waiting=true},changeAccount:()=>{token='another-owner'}};
}

for(const os of ['web','android','ios'])test('free ticket for the purchaser opens the actual '+os+' account navigation rather than an unavailable local route',async()=>{
 const t=recipients(os),tree=t.draw(),submit=find(tree,(n:any)=>n.props?.testID==='outing-recipients-continue'),row=find(tree,(n:any)=>n.props?.testID==='outing-recipient-me');assert.equal(row.props['aria-checked'],true);assert.equal(row.props['aria-checked'],row.props.accessibilityState.checked,'Web and native checkbox state agree');assert.equal(submit.props.disabled,false);submit.props.onPress();await settle();t.dismiss();assert.equal(t.closed,1);assert.equal(t.requests.length,1);assert.deepEqual(JSON.parse(JSON.stringify(t.requests[0][1].body.outing.recipientIds)),['me']);assert.deepEqual(t.navigated,[]);assert.equal(t.actions.length,1);const destination=t.actions[0].payload;if(os==='ios')assert.equal(destination.name,'Tickets');else{assert.equal(destination.name,'Tabs');assert.equal(destination.params.screen,'Profile');assert.equal(destination.params.params.screen,'Tickets')}t.h.unmount();
});

test('friend-only free registration still opens Ticket transfers and never the purchaser wallet',async()=>{
 const t=recipients('web');let tree=t.draw();find(tree,(n:any)=>n.props?.testID==='outing-recipient-me').props.onPress();tree=t.draw();find(tree,(n:any)=>n.props?.testID==='outing-recipient-friend').props.onPress();tree=t.draw();find(tree,(n:any)=>n.props?.testID==='outing-recipients-continue').props.onPress();await settle();t.dismiss();assert.equal(t.closed,1);assert.deepEqual(t.navigated,[['TicketTransfers']]);assert.deepEqual(t.actions,[]);assert.deepEqual(JSON.parse(JSON.stringify(t.requests[0][1].body.outing.recipientIds)),['friend']);t.h.unmount();
});

test('checkout review preserves the friend and never reintroduces the buyer',()=>{
 const t=recipients('ios','friend'),tree=t.draw();
 assert.ok(find(tree,(n:any)=>n.props?.testID==='outing-recipient-friend').props.accessibilityState.checked);
 assert.equal(find(tree,(n:any)=>n.props?.testID==='outing-recipient-me'),undefined);
 assert.equal(find(tree,(n:any)=>n.props?.testID==='outing-self-extra'),undefined);
 assert.equal(t.requests.length,0);t.h.unmount();
});

test('reviewing a removed tier retains friends for a later night and requires a fresh choice',()=>{
 const t=recipients('ios','sold-out'),tree=t.draw();
 assert.ok(find(tree,(n:any)=>n.props?.testID==='outing-recipient-friend').props.accessibilityState.checked);
 assert.equal(find(tree,(n:any)=>n.props?.testID==='outing-recipients-continue'),undefined);
 find(tree,(n:any)=>n.props?.testID==='outing-tier-free').props.onPress();
 assert.equal(find(t.draw(),(n:any)=>n.props?.testID==='outing-recipients-continue').props.disabled,false);
 assert.equal(t.requests.length,0);t.h.unmount();
});

test('failed free registration does not navigate or close the selection',async()=>{
 const t=recipients('web');t.fail();const tree=t.draw();find(tree,(n:any)=>n.props?.testID==='outing-recipients-continue').props.onPress();await settle();assert.equal(t.closed,0);assert.deepEqual(t.navigated,[]);assert.deepEqual(t.actions,[]);assert.ok(find(t.draw(),(n:any)=>n.props?.accessibilityRole==='alert'));t.h.unmount();
});

for(const state of ['unknown','valid'])test('free ticket selection refuses '+state+' access without a group override',async()=>{
 const t=recipients('web');t.members[0]!.ticketState=state;t.members[0]!.hasTicket=state==='valid';const tree=t.draw();
 const row=find(tree,(n:any)=>n.props?.testID==='outing-recipient-me');assert.ok(row.props.accessibilityState.disabled);
 const submit=find(tree,(n:any)=>n.props?.testID==='outing-recipients-continue');assert.ok(!submit||submit.props.disabled);
 assert.equal(find(tree,(n:any)=>n.props?.testID==='outing-self-extra'),undefined);submit?.props.onPress();await settle();assert.equal(t.requests.length,0);t.h.unmount();
});

test('closing during free registration cannot queue wallet navigation after the close request',async()=>{
 const t=recipients('ios');t.delay();find(t.draw(),(n:any)=>n.props?.testID==='outing-recipients-continue').props.onPress();await settle();
 const sheet=find(t.draw(),(n:any)=>n.props?.testID==='group-recipient-sheet');sheet.props.onRequestClose();t.reply.resolve();await settle();
 const closing=find(t.draw(),(n:any)=>n.props?.testID==='group-recipient-sheet');closing.props.onDismiss();assert.equal(t.closed,1);assert.deepEqual(t.actions,[]);assert.deepEqual(t.navigated,[]);t.h.unmount();
});

test('switching accounts before dismissal invalidates queued wallet navigation',async()=>{
 const t=recipients('ios');find(t.draw(),(n:any)=>n.props?.testID==='outing-recipients-continue').props.onPress();await settle();
 const sheet=find(t.draw(),(n:any)=>n.props?.testID==='group-recipient-sheet');assert.equal(sheet.props.closing,true);t.changeAccount();sheet.props.onDismiss();assert.equal(t.closed,1);assert.deepEqual(t.actions,[]);assert.deepEqual(t.navigated,[]);t.h.unmount();
});

test('an acknowledgement after recipient sheet unmount never opens the wallet',async()=>{
 const t=recipients('ios');t.delay();find(t.draw(),(n:any)=>n.props?.testID==='outing-recipients-continue').props.onPress();await settle();t.h.unmount();t.reply.resolve();await settle();assert.equal(t.closed,0);assert.deepEqual(t.actions,[]);assert.deepEqual(t.navigated,[]);
});

test('recipient recovery refreshes canonical outing only after dismissal and never replays registration',async()=>{
 const t=recipients('ios');t.fail({code:'OUTING_RECIPIENTS_CHANGED',data:{error:'OUTING_RECIPIENTS_CHANGED',reason:'outing_changed'}});find(t.draw(),(n:any)=>n.props?.testID==='outing-recipients-continue').props.onPress();await settle();
 let tree=t.draw();assert.equal(find(tree,(n:any)=>n.props?.testID==='outing-recipients-continue'),undefined);find(tree,(n:any)=>n.props?.testID==='outing-recipient-recovery').props.onPress();assert.equal(t.reviews,0);tree=t.draw();find(tree,(n:any)=>n.props?.testID==='group-recipient-sheet').props.onDismiss();assert.equal(t.reviews,1);assert.equal(t.closed,1);assert.equal(t.requests.length,1);assert.ok(t.invalidated.some((entry:any)=>entry.queryKey[0]==='event'));t.h.unmount();
});

test('legacy unverified ownership is labelled unknown even if hasTicket was false',()=>{
 const t=recipients('ios');delete (t.members[0] as any).ticketState;const tree=t.draw();assert.ok(find(tree,(n:any)=>n.type==='Text'&&n.props.children==='groups.verifyingAccess'));t.h.unmount();
});
