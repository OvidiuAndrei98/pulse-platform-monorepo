import test from 'node:test';
import assert from 'node:assert/strict';
import {groupTicketOfferReason} from '../src/checkout/ticketAvailability';

const now=Date.UTC(2026,10,18,18);
const time=(days:number)=>new Date(now+days*86400000).toISOString();
const standard={id:'general',priceRon:150,capacity:10,ticketsSold:2,startSales:time(-3),endSales:time(1)};
const event={status:'published',endTime:time(2),organizerId:'club',ticketTypes:[standard]};

test('unknown catalogue, empty catalogue and verified sellout have different customer states',()=>{
  const state=(overrides:Partial<Parameters<typeof groupTicketOfferReason>[0]>)=>groupTicketOfferReason({...event,...overrides},'buyer',now);
  assert.equal(state({}),undefined);
  assert.equal(state({ticketTypes:undefined}),'groups.ticketCheckFailed');
  assert.equal(state({ticketTypes:[]}), 'groups.ticketNotListed');
  assert.equal(state({ticketTypes:[],ticketCatalogIncomplete:true}), 'groups.ticketCheckFailed');
  assert.equal(state({ticketTypes:[{...standard,priceRon:NaN}]}), 'groups.ticketCheckFailed');
  assert.equal(state({ticketTypes:[{...standard,capacity:0,ticketsSold:0}]}),'groups.ticketNotListed');
  assert.equal(state({ticketTypes:[{...standard,ticketsSold:10}]}),'groups.ticketSoldOut');
  assert.equal(state({ticketTypes:[{...standard,ticketsSold:10},{...standard,startSales:time(.5)}]}),'groups.ticketSalesUpcoming');
  assert.equal(state({ticketTypes:[{...standard,endSales:time(-1)}]}),'groups.ticketSalesClosed');
  assert.equal(state({status:'cancelled'}),'groups.ticketSalesClosed');
  assert.equal(state({endTime:time(-1)}),'groups.ticketSalesClosed');
  assert.equal(state({organizerId:'buyer'}),'groups.ticketOwnEvent');
});
