import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import { isMapCredit, isMapDocument, mergeMapDocumentState, parseMapMessage } from '../src/map/webview/bridge';

for (const scenario of [
  { name: 'Expo Go', expoGo: true, camera: false, map: false, native: false },
  { name: 'complete native binary', expoGo: false, camera: true, map: true, native: true },
  { name: 'host detection false with missing native camera', expoGo: false, camera: false, map: false, native: false },
  { name: 'partial native binary without map view', expoGo: false, camera: true, map: false, native: false },
]) test(`map startup chooses a safe renderer in ${scenario.name}`, () => {
  const source = readFileSync(new URL('../src/map/EventMap.tsx', import.meta.url), 'utf8');
  const code = transformSync(source, { loader: 'tsx', format: 'cjs' }).code;
  const Renderer = () => null, module = { exports: {} as { EventMap?: unknown } };
  const requested: string[] = [];
  const probes: string[] = [];
  runInNewContext(code, { module, exports: module.exports, require(id: string) {
    requested.push(id);
    if (id === 'expo') return { isRunningInExpoGo: () => scenario.expoGo };
    if (id === 'react-native') return { TurboModuleRegistry: { get(name: string) {
      probes.push(name);
      if (name === 'MLRNCameraModule') return scenario.camera ? {} : null;
      if (name === 'MLRNMapViewModule') return scenario.map ? {} : null;
      throw new Error('Unexpected native capability: ' + name);
    } } };
    if (id === (scenario.native ? './EventMapNative' : './EventMapExpoGo')) return { EventMapExpoGo: Renderer, EventMapNative: Renderer };
    throw new Error(`Unavailable native module evaluated: ${id}`);
  } });
  assert.equal(module.exports.EventMap, Renderer);
  assert.deepEqual(requested, ['expo', 'react-native', scenario.native ? './EventMapNative' : './EventMapExpoGo']);
  if (scenario.expoGo) assert.deepEqual(probes, [], 'Expo Go never probes or imports the native package');
  else assert.deepEqual(probes, scenario.camera ? ['MLRNCameraModule', 'MLRNMapViewModule'] : ['MLRNCameraModule']);
});

test('evaluating an unused native renderer never initializes MapLibre TurboModules', () => {
  const source = readFileSync(new URL('../src/map/EventMapNative.tsx', import.meta.url), 'utf8');
  const code = transformSync(source, { loader: 'tsx', format: 'cjs' }).code;
  const module = { exports: {} as { EventMapNative?: unknown } };
  runInNewContext(code, { module, exports: module.exports, require(id: string) {
    if (id === '@maplibre/maplibre-react-native') throw new Error('Native package evaluated before a compatible renderer was mounted');
    if (id === 'react-native') return { StyleSheet: { create: (value: unknown) => value } };
    if (id === '../ui/theme') return { colors: {} };
    return {};
  } });
  assert.equal(typeof module.exports.EventMapNative, 'function');
});

test('map bridge accepts valid viewport and selection messages, rejects malformed coordinates', () => {
  assert.deepEqual(parseMapMessage('{"type":"viewport","center":{"latitude":44,"longitude":26},"zoom":18}'), {
    type: 'viewport', center: { latitude: 44, longitude: 26 }, zoom: 18,
  });
  assert.deepEqual(parseMapMessage('{"type":"point","point":{"x":12,"y":30}}'), { type: 'point', point: { x: 12, y: 30 } });
  assert.deepEqual(parseMapMessage('{"type":"select","id":null}'), { type: 'select', id: null });
  assert.deepEqual(parseMapMessage(JSON.stringify({type:'group',ids:['a','b'],scope:'this search'})),
    {type:'group',ids:['a','b'],scope:'this search'});
  const front = {type:'group',ids:['a','b'],scope:'this search',frontId:'b'};
  assert.deepEqual(parseMapMessage(JSON.stringify(front)), front);
  assert.equal(parseMapMessage(JSON.stringify({...front,frontId:'other'})), null);
  assert.equal(parseMapMessage(JSON.stringify({...front,frontId:2})), null);
  assert.deepEqual(parseMapMessage('{"type":"select","id":"a","scope":"old"}'), {type:'select',id:'a',scope:'old'});
  for(const ids of [null, [], ['a'], ['a','a'], ['a',42]])assert.equal(parseMapMessage(JSON.stringify({type:'group',ids})),null);
  for (const raw of ['null', '{', '[]', '{"type":"ready2"}', '{"type":"error","failed":"true"}',
    '{"type":"viewport","center":{"latitude":95,"longitude":26},"zoom":18}',
    '{"type":"viewport","center":{"latitude":44,"longitude":26},"zoom":100}',
    '{"type":"point","point":{"x":"12","y":30}}', '{"type":"select","id":1}']) {
    assert.equal(parseMapMessage(raw), null, raw);
  }
});

test('Expo Go keeps the catalogue during selection changes and rejects stale snapshots and foreign patches', () => {
  const camera = { center:{latitude:44,longitude:26}, zoom:15 };
  const full = { ...camera, scope:'all', dataRevision:2, events:[] };
  const previous = mergeMapDocumentState(undefined, full)!;
  const patched = mergeMapDocumentState(previous, {...camera,scope:'all',dataRevision:2,selected:'b'});
  assert.equal(patched?.selected, 'b');
  assert.equal(patched?.events, previous.events);
  for (const payload of [{...full,dataRevision:1},{...camera,dataRevision:3,scope:'all'},{...camera,scope:'other',dataRevision:2}]) {
    assert.equal(mergeMapDocumentState(previous,payload),null);
  }
  assert.equal(mergeMapDocumentState(undefined,{...camera,scope:'all',dataRevision:2}),null);
  const pick = { type:'group', scope:'all', dataRevision:2, frontId:'b', ids:['a','b'] };
  assert.deepEqual(parseMapMessage(JSON.stringify(pick)),pick);
  assert.equal(parseMapMessage(JSON.stringify({...pick,dataRevision:-1})),null);
});

test('map document and attribution navigation are limited to the intended destinations', () => {
  assert.equal(isMapDocument('about:blank'), true);
  assert.equal(isMapDocument('https://spottr-map.invalid/'), true);
  assert.equal(isMapDocument('https://spottr-map.invalid.evil.test/'), false);
  assert.equal(isMapCredit('https://www.openstreetmap.org/copyright'), true);
  for (const url of ['javascript:alert(1)', 'https://evil.test', 'https://openfreemap.org.evil.test/', 'https://user:pass@openfreemap.org/']) {
    assert.equal(isMapCredit(url), false);
  }
});
