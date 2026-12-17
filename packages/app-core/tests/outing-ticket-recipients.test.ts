import test from 'node:test';
import assert from 'node:assert/strict';
import { type OutingPlan } from '../src/outings/model';
import { eligibleTicketTier, giftWindowOpen, outingTicketActions, recipientStatusKey, selectTicketRecipients, ticketCheckoutSelection } from '../src/outings/experience';
import { checkoutTotals } from '../src/checkout/totals';
import { hasTicketCode } from '../src/tickets/wallet';

type Person=OutingPlan['members'][number];
const now=Date.parse('2026-12-17T15:00:00Z');
const startTime='2026-12-21T18:00:00Z',endTime='2026-12-22T01:00:00Z';
const member=(userId:string,props:Partial<Person>={}):Person=>({userId,username:userId,status:'accepted',attendance:'yes',ticketState:'none',hasTicket:false,...props});
const me=member('me',{hasTicket:true,ticketState:'valid',myAccessVersion:'a'.repeat(64)});
const plan:OutingPlan={id:'outing',title:'Night',ownerId:'me',status:'accepted',expiresAt:endTime,decisionRound:2,chosenEventId:'event',sessionId:'s2',membershipId:'join',
 members:[me,member('yes'),member('declined',{attendance:'no'}),member('undecided',{attendance:'unanswered'}),member('held',{reserved:true}),member('gift',{ticketState:'offered'}),member('payment',{ticketState:'processing'}),member('used',{ticketState:'used'}),member('pending',{status:'pending'}),member('unknown',{ticketState:'unknown'})],
 options:[{eventId:'event',sessionId:'s2',title:'Night',location:'Club',startTime,endTime,available:true,ticketAvailability:'on_sale'}]};
const cart={plan,people:[],actor:'me',transferable:true};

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
 assert.deepEqual(ticketCheckoutSelection(plan,['yes']),{planId:'outing',sessionId:'s2',decisionRound:2,membershipId:'join',recipientIds:['yes']});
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
