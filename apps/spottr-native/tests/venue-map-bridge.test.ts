import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readVenueMessage } from '../src/venues/mapBridge';

const parse = (action: unknown, revision = 2) => readVenueMessage(JSON.stringify({ revision, action }), 2);

test('only current bounded object and room gestures cross the WebView bridge',()=>{
  const action={kind:'object',session:'venue.8',id:'bar-1',zone:'roof',point:{x:1,y:2}};
  assert.deepEqual(parse(action),action);
  assert.equal(parse(action,1),null);
  assert.equal(parse({...action,rotation:Infinity}),null);
  assert.equal(parse({...action,id:''}),null);
  assert.equal(parse({...action,extra:'a'.repeat(3000)}),null);
  assert.equal(parse({...action,kind:'room',edge:256}),null);
  assert.equal(parse({...action,kind:'room',door:{x:3}}),null);
});

test('venue WebView only accepts recognized editor actions from the current revision', () => {
  const point = { kind: 'point', point: { x: 1, y: -3.2 }, index: 0 };
  assert.deepEqual(parse(point), point);
  assert.equal(parse(point,1), null);
  assert.equal(parse({...point, index:-1}), null);
  assert.equal(parse({...point, point:{ x: null, y: 1 }}), null);
  assert.equal(parse({ kind: 'control', control:'publish' }), null);
  assert.equal(parse({ kind:'camera', camera:{center:[40,180], pitch:0, bearing:10, zoom:16} }), null);
  assert.equal(readVenueMessage('ready',0), 'ready');
  assert.equal(readVenueMessage('not-json',3), null);
  assert.equal(readVenueMessage('x'.repeat(1_000_001),2), null);
});

test('reject incomplete or malformed candidate geometry at the document boundary', () => {
  const item = { polygons:[{outer:[{x:0,y:0},{x:1,y:0},{x:0,y:1}], holes:[]}],
    id:'one', base:0, distance:0, inside:true, incomplete:false, part:false, component:0 };
  const action = { kind:'candidates', items:[item], tapped:false };
  assert.deepEqual(parse(action),action);
  assert.equal(parse({...action, items:[{...item, polygons:[{ outer:[1,2], holes:[] }]}]}),null);
  assert.equal(parse({...action, items:[{...item, component:'0'}]}),null);
});
