import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutTotals } from '@packages/app-core/checkout/totals';
import { changeGroups, checkoutItem, groupKey, groupLimit, groupPriceRon, individualCount } from '@packages/app-core/checkout/offers';
import { changeTicketQuantity, getTicketAvailability, initialTicketQuantities, isTicketSelectionAvailable, retainAvailableTickets,
  ticketQuantityLimit, ticketSelectionMode } from '@packages/app-core/checkout/ticketAvailability';
import { editableOffers, offerControls, offerPreview, redactOfferCode, resolveOffers } from '@packages/app-core/events/ticketOffers';

const id="21345678-0000-0000-0000-000000000001";
const mark=groupKey(id);
const startsAt="2027-01-01T10:00:00Z";
const endsAt="2027-01-31T10:00:00Z";
const now=Date.parse(startsAt);
const groupOffer={size:4,totalPriceRon:320,limit:10,perOrder:2,startsAt,endsAt,individualSales:true};
const ticket={id,priceRon:100,capacity:40,ticketsSold:33,startSales:startsAt,endSales:endsAt,groupOffer};
const tier={...ticket,ticketsSold:0};
const single={[id]:1};
const group={[id]:4,[mark]:1};

test("four-person group and three singles use the seven available seats",()=>{
  assert.equal(groupLimit([ticket],{},id,now),1);
  assert.deepEqual(changeGroups([ticket],{},id,2,now),{});
  assert.deepEqual(changeGroups([ticket],{},id,1,now),group);
  assert.equal(ticketQuantityLimit([ticket],group,id,now),7);
  const mixed=changeTicketQuantity([ticket],group,id,7,now);
  assert.equal(individualCount(ticket,mixed),3);
  assert.deepEqual(changeTicketQuantity([ticket],mixed,id,8,now),mixed);
  assert.deepEqual(changeTicketQuantity([ticket],mixed,id,3,now),mixed);
  assert.deepEqual(changeGroups([ticket],mixed,id,0,now),{[id]:3});
  assert.deepEqual(checkoutItem(ticket,mixed,"grant"),{ticketTypeId:id,quantity:7,groupCount:1,unlockToken:"grant"});
  assert.equal(ticketSelectionMode([ticket],mixed),"paid");
  assert.equal(isTicketSelectionAvailable([ticket],mixed,now),true);
  assert.equal(isTicketSelectionAvailable([ticket],mixed,Date.parse(endsAt)),false);
  assert.deepEqual(retainAvailableTickets([{...ticket,ticketsSold:34}],mixed,now),{});
});

test("stock, code and order limits count people and protect the final group",()=>{
  const locked={...tier,accessPolicy:{startsAt,endsAt,limit:10,perOrder:4}};
  assert.equal(groupLimit([locked],single,id,now),0);
  assert.equal(groupLimit([locked],{},id,now),1);
  assert.equal(groupLimit([{...locked,ticketsSold:7}],{},id,now),0);
  assert.equal(groupLimit([{...tier,groupCount:9}],{},id,now),1);
  assert.equal(groupLimit([{...tier,groupCount:10}],{},id,now),0);
  assert.deepEqual(retainAvailableTickets([{...tier,groupCount:10}],group,now),{});
  assert.equal(groupLimit([tier,{...tier,id:"b"},{...tier,id:"c"}],{b:8,c:5},id,now),0);
  assert.equal(isTicketSelectionAvailable([locked],{[id]:5,[mark]:1},now),false);
  const exclusive={...tier,groupOffer:{...groupOffer,individualSales:false}};
  assert.equal(isTicketSelectionAvailable([exclusive],single,now),false);
  assert.equal(isTicketSelectionAvailable([exclusive],group,now),true);
  assert.equal(getTicketAvailability({...exclusive,ticketsSold:37},now),"sold-out");
  assert.equal(getTicketAvailability({...exclusive,groupCount:10},now),"sold-out");
  assert.equal(getTicketAvailability({...tier,ticketsSold:37},now),"available");
  assert.equal(isTicketSelectionAvailable([tier],{[id]:3,[mark]:1},now),false);
  assert.deepEqual(initialTicketQuantities({[mark]:1}),{});
  assert.deepEqual(initialTicketQuantities(group),group);
});

test("quote uses individual fees and no promo stacking across a mixed basket",()=>{
  const config={ticketTypes:[tier,{...tier,id:"b",priceRon:50}],commissionRateBps:0,commissionPerTicketBani:150};
  const basket=changeGroups(config.ticketTypes,{b:2},id,2,now);
  const result=checkoutTotals(config,basket,30);
  assert.equal(result.count,10);
  assert.equal(result.subtotal,740);
  assert.equal(result.discount,0);
  assert.equal(result.total,755);
  assert.equal(checkoutTotals(config,single,30).discount,30);
  assert.equal(groupPriceRon({...tier,priceRon:101,groupOffer:{...groupOffer,size:3,totalPriceRon:undefined,discountPercent:50}}),152);
});

test("template keeps intent, never copies secrets and requires a fresh validity period",()=>{
  const accessPolicy={startsAt,endsAt,perOrder:4,limit:40};
  const source={...tier,accessPolicy,accessCode:"temporary-private-fixture"};
  assert.equal(JSON.stringify(source,redactOfferCode).includes(source.accessCode),false);
  const clone=editableOffers(source,true);
  assert.equal(clone.accessCode,undefined);
  assert.equal(clone.accessPolicy?.startsAt,"");
  assert.equal(clone.groupOffer?.endsAt,"");
  assert.equal(clone.groupOffer?.size,4);
  const draft={...tier,startSales:"2027-02-01T12:00",endSales:"2027-02-20T12:00",...clone};
  assert.ok(resolveOffers(draft).errors.accessCode);
  const {result,errors}=resolveOffers({...draft,accessCode:source.accessCode});
  assert.deepEqual(errors,{});
  assert.equal(Date.parse(result.groupOffer!.startsAt),Date.parse("2027-02-01T10:00:00Z"));
  assert.match(offerPreview(draft,"en"),/320 RON.*80 RON.*Save 80 RON.*4 inventory units/);
  const edits=resolveOffers(draft,result);
  assert.deepEqual(edits.errors,{});
  assert.equal(edits.result.accessCode,undefined);
  const applied={...draft};
  offerControls(draft,patch=>Object.assign(applied,patch)).togglePolicy(false);
  assert.equal(applied.clearAccessPolicy,true);
  assert.equal(applied.accessPolicy,undefined);
});
