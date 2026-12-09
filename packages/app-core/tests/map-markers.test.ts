import assert from 'node:assert/strict';
import test from 'node:test';
import { isEventLive, isEventPublic, nextLiveBoundary } from '../src/events/live';
import { clusterEvents, clusterZoom, radialPositions } from '../src/maps/geometry';
import { EVENT_MARKER_HEIGHT, EVENT_MARKER_BODY_CENTER_Y, EVENT_MARKER_OFFSET_Y, IOS_EVENT_PIN_HEIGHT, IOS_EVENT_PIN_TIP_ORIGIN_Y } from '../src/maps/eventPin';

const now=Date.parse('2026-12-09T20:00:00Z');
const event=(id:string,patch={})=>({id,latitude:44.4323,longitude:26.1063,status:'published',startTime:new Date(now-1000).toISOString(),endTime:new Date(now+1000).toISOString(),...patch});

test('one live rule includes start, excludes end and never invents a missing end or trusts a stale flag',()=>{
  const row=event('a');assert.ok(isEventLive(row,now));
  assert.ok(isEventLive({...row,startTime:new Date(now).toISOString()},now));
  for(const patch of [{endTime:new Date(now).toISOString()},{startTime:new Date(now+1).toISOString()},{endTime:undefined},{endTime:'bad'},{status:'cancelled'},{status:'draft'}])assert.equal(isEventLive({...row,...patch},now),false);
  assert.equal(isEventLive({...row,endTime:'',isLive:true} as typeof row,now),false);
  assert.equal(isEventPublic({status:'cancelled'}),false);
  assert.equal(nextLiveBoundary([row],now),now+1000);
});

test('cluster total/live counts are derived from the same map collection',()=>{
  const rows=[event('live'),event('future',{startTime:new Date(now+5000).toISOString()}),event('cancelled',{status:'cancelled'})];
  const groups=clusterEvents(rows.filter(isEventPublic),13);assert.equal(groups.length,1);
  assert.equal(groups[0]!.events.length,2);assert.equal(groups[0]!.events.filter(row=>isEventLive(row,now)).length,1);
  assert.deepEqual(groups[0]!.events.map(row=>row.id),['live','future']);
});

test('the original cluster zoom and radial expansion remain unchanged',()=>{
  const same=clusterEvents([event('a'),event('b')],13)[0]!;
  assert.equal(clusterZoom(same,12),18);
  assert.equal(clusterZoom(same,19),19);
  const nearby=clusterEvents([event('a'),event('b',{latitude:44.4326,longitude:26.1066})],13)[0]!;
  assert.equal(clusterZoom(nearby,12),14);
  const radial=radialPositions(same,19);assert.deepEqual(radial.map(row=>row.event.id),['a','b']);
  assert.notDeepEqual(radial[0]!.coordinate,radial[1]!.coordinate);
  assert.equal(same.events.length,2,'Drawing separated pins does not change cluster membership');
});

test('a fixed badge frame preserves the exact visible pin tip independently of live and selection',()=>{
  const tipFromFrame=EVENT_MARKER_BODY_CENTER_Y-IOS_EVENT_PIN_HEIGHT/2+IOS_EVENT_PIN_TIP_ORIGIN_Y;
  assert.ok(Math.abs(EVENT_MARKER_HEIGHT/2-EVENT_MARKER_OFFSET_Y-tipFromFrame)<1e-10);
  assert.ok(EVENT_MARKER_HEIGHT>60,'Badge and aura fit inside the touch frame');
});
