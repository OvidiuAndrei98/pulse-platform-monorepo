import test from 'node:test';
import assert from 'node:assert/strict';
import { type OutingPlan } from '../src/outings/model';
import { recipientReview,currentTicketReview, eligibleTicketTier, giftWindowOpen, outingTicketActions, planTicketOffers, purchaseScopeChanged, recipientStatusKey, selectTicketRecipients, ticketCheckoutSelection } from '../src/outings/experience';
import { checkoutTotals } from '../src/checkout/totals';
import { hasTicketCode } from '../src/tickets/wallet';

type Person=OutingPlan['members'][number];
const now=Date.parse('2026-12-17T15:00:00Z');
const startTime='2026-12-21T18:00:00Z',endTime='2026-12-22T01:00:00Z';
const member=(userId:string,props:Partial<Person>={}):Person=>({userId,membershipId:'member-'+userId,username:userId,status:'accepted',attendance:'yes',ticketState:'none',hasTicket:false,...props});
const me=member('me',{hasTicket:true,ticketState:'valid',myAccessVersion:'a'.repeat(64)});
const plan:OutingPlan={revision:3,id:'outing',title:'Night',ownerId:'me',status:'accepted',expiresAt:endTime,decisionRound:2,chosenEventId:'event',sessionId:'s2',membershipId:'join',
 members:[me,member('yes'),member('declined',{attendance:'no'}),member('undecided',{attendance:'unanswered'}),member('held',{reserved:true}),member('gift',{ticketState:'offered'}),member('payment',{ticketState:'processing'}),member('used',{ticketState:'used'}),member('pending',{status:'pending'}),member('unknown',{ticketState:'unknown'})],
 options:[{eventId:'event',sessionId:'s2',title:'Night',location:'Club',startTime,endTime,available:true,ticketAvailability:'on_sale'}]};
const cart={plan,people:[],actor:'me',transferable:true};

test('a ticket for a friend never includes the purchaser or their extra-ticket confirmation',()=>{
 const targeted=selectTicketRecipients({...cart,friendsOnly:true,ids:['yes']});
 assert.deepEqual(targeted.selected,['yes']);
 assert.equal(targeted.supplement,undefined);
 const noTicket=selectTicketRecipients({...cart,plan:{...plan,members:[member('me'),member('yes')]},friendsOnly:true});
 assert.deepEqual(noTicket.toggleAll(),['yes']);
 assert.deepEqual(noTicket.toggle('me'),[]);
});
test('a solo member with an invitation never gets a generic Buy for friends action',()=>{
 const wallet=[{id:'mine',eventId:'event',sessionIds:['s2'],isValidated:false,endTime}];
 const solo=outingTicketActions({...plan,members:[me,member('invited',{status:'pending'})]},'me',wallet,[],now);
 assert.equal(solo.friendIds.size,0);
 assert.equal(solo.canBuySelf,false);
 assert.equal(solo.canBuyExtra,true);
 const group=outingTicketActions(plan,'me',wallet,[],now);
 assert.deepEqual([...group.friendIds],['yes','declined','undecided']);
 assert.equal(outingTicketActions({...plan,giftPurchasesAvailable:false},'me',wallet,[],now).friendIds.size,0);
 assert.equal(outingTicketActions({...plan,myCheckoutReservation:{orderId:'payment'}},'me',wallet,[],now).friendIds.size,0);
});
test('the cheapest transferable offer comes first and terms must be current',()=>{
 const general={id:'g',name:'General',sessionIds:['s2'],priceRon:50,capacity:4,ticketsSold:1,startSales:'2026-11-01T10:00:00Z',endSales:startTime};
 const vip={...general,id:'vip',name:'VIP',priceRon:75};
 const expired={...general,id:'pass',sessionIds:['s1','s2'],priceRon:20};
 const event={organizerId:'org',status:'published',startTime,endTime,ticketTypes:[vip,expired,general],program:{sessions:[{id:'s1',startTime:'2026-12-01T15:00:00Z'},{id:'s2',startTime}]}};
 const catalogue=planTicketOffers(event,plan,now,'friends');
 assert.deepEqual(catalogue.types,[general,vip]);assert.equal(catalogue.needsChoice,true);
 const review=(e=event,p=plan)=>currentTicketReview(e,p,'me',['yes','undecided'],'g',undefined,false,now);
 assert.ok(review());
 const declined={...plan,members:[me,member('yes',{attendance:'no'}),member('undecided')]};
 assert.notEqual(review(event,declined),review());
 const changed=selectTicketRecipients({...cart,plan:declined,selectionMode:'confirmed',ids:['yes']});
 assert.deepEqual(changed.removed,['yes']);
 assert.deepEqual(changed.selected,[]);
 assert.deepEqual(recipientReview(declined,['yes'],'explicit','g',50).declined.map(m=>m.userId),['yes']);
 assert.deepEqual(ticketCheckoutSelection(declined,['yes'],undefined,'explicit',['yes']).declinedConfirmedIds,['yes']);
 assert.equal(review(event,{...plan,options:[{...plan.options![0]!,sessionId:'s1'}]}),undefined);
 assert.equal(review(event,{...plan,options:[{...plan.options![0]!,title:''}]}),undefined);
 assert.equal(review(event,{...plan,members:[me,member('yes',{membershipId:undefined}),member('undecided')]}),undefined);
 assert.notEqual(review(),review({...event,ticketTypes:[{...general,priceRon:100}]}));
 assert.notEqual(review(),review({...event,ticketTypes:[{...general,priceRon:53}]}));
 assert.notEqual(review(),review({...event,ticketTypes:[{...general,sessionIds:['s2','s3']}]}));
 assert.equal(review({...event,ticketTypes:[{...general,capacity:2}]}),undefined);
 assert.equal(review(event,{...plan,members:[me,member('yes')]}),undefined);
 assert.ok(purchaseScopeChanged(plan,{...plan,decisionRound:3}));
 assert.ok(purchaseScopeChanged(plan,{...plan,sessionId:'s1'}));
 assert.ok(purchaseScopeChanged(plan,{...plan,membershipId:'another'}));
});

test('bulk and manual choices exclude unrelated, unknown and duplicate admission',()=>{
 const s=selectTicketRecipients(cart);
 assert.deepEqual(s.available.map(x=>x.userId),['yes','declined','undecided']);
 assert.deepEqual(s.toggleAll(),['yes']);
 assert.deepEqual(s.toggle('undecided'),['undecided']);
 assert.deepEqual(s.toggle('me'),[]);
 assert.deepEqual(selectTicketRecipients({...cart,transferable:false}).available,[]);
 assert.equal(s.supplement,me.myAccessVersion);
 assert.equal(recipientStatusKey(me,'me'),'groups.youHaveTicket');
 assert.equal(recipientStatusKey(member('unverified',{ticketState:undefined}),'me'),'groups.verifyingAccess');
 assert.deepEqual(ticketCheckoutSelection(plan,['yes']),{planId:'outing',sessionId:'s2',decisionRound:2,membershipId:'join',revision:3,selectionMode:'explicit',recipientMembershipIds:['member-yes'],recipientIds:['yes']});
 const extra={ticketTypeId:'tier',accessVersion:me.myAccessVersion!};
 assert.deepEqual(ticketCheckoutSelection(plan,['me'],extra),{sessionId:'s2',decisionRound:0,recipientIds:['me'],selfExtra:extra});
});
test('a refreshed basket only keeps eligible people and recalculates discounted units and fees',()=>{
 const event={ticketTypes:[{id:'tier',priceRon:50}]};
 const result=selectTicketRecipients({...cart,ids:['yes','payment','yes','held','left']});
 assert.deepEqual(result.selected,['yes']);
 assert.deepEqual(result.removed,['payment','held','left']);
 const reduced=checkoutTotals(event,{tier:result.selected.length},20);
 assert.equal(reduced.discount,10);assert.equal(reduced.total,43.7);
 assert.deepEqual(selectTicketRecipients({...cart,ids:['payment','held']}).selected,[]);
 assert.equal(result.allSelected,true);
});
test('only actual coverage grants a session and a multi-session gift expires at first admission',()=>{
 const tier={sessionIds:['s1','s2']},event={startTime,program:{sessions:[{id:'s1',startTime:'2026-12-16T18:00:00Z'},{id:'s2',startTime}]}};
 assert.equal(eligibleTicketTier(plan,tier,now),true);
 assert.equal(eligibleTicketTier(plan,{sessionIds:['s1']},now),false);
 assert.equal(eligibleTicketTier(plan,{},now),false);
 assert.equal(eligibleTicketTier({...plan,destinationInvalid:true},tier,now),false);
 assert.equal(eligibleTicketTier(plan,tier,Date.parse(endTime)),false);
 assert.equal(giftWindowOpen(event,tier,plan,now),false);
 assert.equal(giftWindowOpen(event,{sessionIds:['s2']},plan,now),true);
 assert.equal(giftWindowOpen(event,{sessionIds:['unknown']},plan,now),false);
});
test('only usable personal admission enters QR and a transfer cannot move between nights',()=>{
 const ticket={id:'owned',eventId:'event',ticketTypeName:'General',isValidated:false,validationHash:'fixture',startTime,endTime,sessionIds:['s2']};
 const wallet=[ticket,{...ticket,id:'used',isValidated:true},{...ticket,id:'night-1',sessionIds:['s1']},{...ticket,id:'sent',assignedRecipientId:'other'},{...ticket,id:'refund',admissionBlocked:true}] as Parameters<typeof outingTicketActions>[2];
 const gifts=[{id:'offered',eventId:'event',recipientId:'me',status:'pending',expiresAt:startTime,sessionIds:['s1']}] as Parameters<typeof outingTicketActions>[3];
 const current=outingTicketActions(plan,'me',wallet,gifts,now);
 assert.deepEqual(current.owned,[ticket]);assert.equal(current.incoming,undefined);
 assert.equal(current.purchaseAllowed,true);
 assert.equal(hasTicketCode({...ticket,admissionBlocked:true}),false);
 const cancelled=outingTicketActions({...plan,lifecycle:'cancelled',myOrderId:'buyer-order'},'me',wallet,gifts,now);
 assert.equal(cancelled.hasOrder,true);assert.equal(cancelled.purchaseAllowed,false);assert.deepEqual(cancelled.owned,[]);
 const held=outingTicketActions(plan,'held',[],gifts,now);
 assert.equal(held.hasOrder,false);assert.equal(held.purchaseAllowed,false);
});
