import test from "node:test";
import assert from "node:assert/strict";
import { changeGroups, checkoutItem, individualCount } from "@packages/app-core/checkout/offers";
import { normalizeEvent } from "../src/data/events";
import { checkoutTotals, validPaidSelection } from "../src/checkout/data";
import { parseUnlock, withUnlocks, grantFor } from "../src/checkout/privateTickets";

const startsAt = "2026-01-01T04:00:00Z", endsAt = "2026-01-15T04:00:00Z";
const id = "11111111-1111-4111-8111-111111111111", now = Date.parse(startsAt)+500;
const accessPolicy={startsAt,endsAt,limit:12,perOrder:8};
const groupOffer={size:4,totalPriceRon:320,startsAt,endsAt,limit:4,perOrder:2,individualSales:true};
const ticket={id,name:"Club",priceRon:100,capacity:40,startSales:startsAt,endSales:endsAt,groupOffer,groupCount:1};
const base={id,endTime:endsAt,hasLockedTickets:true,ticketTypes:[ticket],organizerAbsorbsServiceFee:true};

test("a group keeps people, package count and price distinct on both checkout paths",()=>{
  const event=normalizeEvent(base)!;
  const selected=changeGroups(event.ticketTypes,{},id,2,now);
  assert.equal(!!event.hasLockedTickets,true);
  assert.equal(individualCount(event.ticketTypes[0]!,selected),0);
  assert.equal(validPaidSelection(event,selected,undefined,now),true);
  assert.equal(checkoutTotals(event,selected,25).total,640);
  assert.deepEqual(checkoutItem(event.ticketTypes[0]!,selected),{ticketTypeId:id,groupCount:2,quantity:8});
  assert.equal(normalizeEvent({...base,ticketTypes:[{...ticket,groupOffer:{...groupOffer,size:-2}}]})?.ticketTypes.length,0);
});
test("private credentials are scoped, expire at the boundary, and never enter a public event",()=>{
  const event=normalizeEvent({...base,ticketTypes:[]})!;
  const response={ticket:{...ticket,accessPolicy},unlockToken:"test-only",expiresAt:endsAt};
  const item=parseUnlock(event,response,"account",now);
  assert.ok(item);
  assert.equal(withUnlocks(event,[item],null,now),event);
  assert.equal(withUnlocks(event,[item],"account",Date.parse(endsAt)),event);
  const local=withUnlocks(event,[item],"account",now);
  assert.equal(local.ticketTypes.length,1);
  assert.equal(event.ticketTypes.length,0);
  assert.equal(JSON.stringify(local).includes("test-only"),false);
  assert.equal(grantFor([item],id,id,"account",now),"test-only");
  assert.equal(grantFor([item],id,id,"different",now),undefined);
  assert.equal(grantFor([item],"different",id,"account",now),undefined);
  assert.equal(grantFor([item],id,id,"account",Date.parse(endsAt)),undefined);
  assert.equal(parseUnlock(event,{...response,ticket},null,now),undefined);
});
