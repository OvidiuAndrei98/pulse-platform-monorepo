import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import * as geometry from '@packages/app-core/maps/geometry';
import * as pinRules from '../src/map/liveEventPin';

// Run the actual component's effects and native callbacks. The bridge can throw
// before it returns a promise, just like MapLibre's findNodeHandle(ref).
function mount(project: (coordinate: number[]) => Promise<number[]>, options: { ios?: boolean } = {}) {
  const slots: any[] = [], effects: (() => void)[] = [], points: any[] = [];
  const checks = new Set<() => void>(), cameraStops: any[] = [], groups: string[][] = [];
  let cursor = 0, tree: any;
  let motionChanged: (value: boolean) => void = () => {};
  let pinVisible = true;
  const native = { project }, camera = { easeTo() {}, flyTo(stop: unknown) { cameraStops.push(stop); }, async setStop(stop: unknown) { cameraStops.push(stop); } };
  const props: any = { events: [{id:'a',latitude:44,longitude:26}, {id:'b',latitude:45,longitude:27}],
    center:{latitude:44,longitude:26}, zoom:18, location:null, selected:'a',
    onClusterSelect:(ids:string[])=>groups.push(ids), onSelect() {}, onViewport() {}, onSelectedPoint:(point: any)=>points.push(point) };
  function hookMemo(factory:()=>unknown, deps: unknown[]) {
    const i=cursor++, old=slots[i];
    if(!old||deps.some((value,n)=>!Object.is(value,old.deps[n]))) slots[i]={value:factory(),deps};
    return slots[i].value;
  }
  const deps: Record<string, any> = {
    react:{...React,
      useRef:(value:unknown)=>slots[cursor++]??={current:value},
      useMemo:hookMemo,
      useState:(value:any)=>{const i=cursor++;slots[i]??={value};return[slots[i].value,(next:any)=>{slots[i].value=typeof next==='function'?next(slots[i].value):next;}];},
      useEffect:(effect:()=>unknown, deps:unknown[])=>{
        const i=cursor++, old=slots[i];
        if(!old||deps.some((value,n)=>!Object.is(value,old.deps[n]))) effects.push(()=>{
          old?.cleanup?.();slots[i]={deps,cleanup:effect()};
        });
      },
    },
    'react-native':{Platform:{OS:options.ios?'ios':'android'},AccessibilityInfo:{isReduceMotionEnabled:async()=>false,addEventListener:(_name:string,handler:typeof motionChanged)=>{motionChanged=handler;return{remove(){}};}},StyleSheet:{absoluteFill:{},create:(v:any)=>v},View:'View'},
    '@maplibre/maplibre-react-native':{Map:'Map',Camera:'Camera',Marker:'Marker'},
    'lucide-react-native':{MapPin:'MapPin'},
    '@packages/app-core/events/map/openFreeMapDark.json':{},
    '@packages/app-core/maps/geometry':geometry,
    '../usePreferences':{usePreferences:()=>({copy:(key:string)=>key})},
    '../ui/Text':{Text:'Text'},'../ui/common':{Feedback:'Feedback'},'../ui/theme':{colors:{}},
    '../data/events':{isLive:(event: {live?:boolean})=>!!event.live},
    './MapCluster':{MapCluster:'MapCluster'},'./IosEventPin':{IosEventPin:'IosEventPin'},'./liveEventPin':pinRules,'./useIosMapPinVisibility':{useIosMapPinVisibility:()=>pinVisible},
  };
  const module={exports:{} as any};
  const code=transformSync(readFileSync(new URL('../src/map/EventMapNative.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'transform'}).code;
  runInNewContext(code,{module,exports:module.exports,require:(id:string)=>{assert.ok(id in deps,id);return deps[id];},
    setTimeout:(check:()=>void)=>{checks.add(check);return check;},clearTimeout:(check:()=>void)=>checks.delete(check)});
  function elements(node:any):any[]{return Array.isArray(node)?node.flatMap(elements):React.isValidElement(node)?[node,...elements((node.props as any).children)]:[];}
  const render=(patch={})=>{
    Object.assign(props,patch);cursor=0;tree=module.exports.EventMapNative(props);
    for(const element of elements(tree))if(element.type==='Map'||element.type==='Camera')element.props.ref.current=element.type==='Map'?native:camera;
    while(effects.length)effects.shift()!();
  };
  const map=()=>elements(tree).find(el=>el.type==='Map').props;
  const load=()=>{map().onDidFinishLoadingMap();render();};
  const retry=()=>{elements(tree).find(el=>el.type==='Feedback').props.retry();render();};
  const unmount=()=>{for(const slot of slots)if(typeof slot?.cleanup==='function')slot.cleanup();};
  render();
  return{render,map,load,retry,unmount,points,cameraStops,groups,runFocusChecks:()=>{for(const check of [...checks]){checks.delete(check);check();}},
    marker:(id:string)=>elements(tree).find(el=>el.type==='Marker'&&el.props.id===id)?.props,
    motion:(value:boolean)=>{motionChanged(value);render();},visibility:(value:boolean)=>{pinVisible=value;render();},
    hasLocalFailure:()=>elements(tree).some(el=>el.type==='Feedback')};
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const latest=(points:any[])=>JSON.parse(JSON.stringify(points.at(-1)));

test('native colocated clusters keep the original zoom and radial behavior with the new design',async()=>{
  const ui=mount(async()=>[30,50],{ios:true});
  ui.render({events:[{id:'a',latitude:44,longitude:26,live:true},{id:'b',latitude:44,longitude:26,live:false}]});
  ui.load();await flush();ui.map().onRegionDidChange({nativeEvent:{zoom:12,center:[26,44]}});ui.render();
  const cluster=ui.marker('cluster:a');assert.ok(cluster);assert.equal(cluster.children.props.count,2);assert.equal(cluster.children.props.liveCount,1);
  cluster.onPress({stopPropagation(){}});assert.equal(ui.cameraStops.at(-1).zoom,18);
  ui.map().onRegionDidChange({nativeEvent:{zoom:18,center:[26,44]}});ui.render();
  assert.ok(ui.marker('a'));assert.ok(ui.marker('b'));assert.notDeepEqual(ui.marker('a').lngLat,ui.marker('b').lngLat);ui.unmount();
});

test('only LIVE iOS events pulse independently of selection, with a fixed tip offset', async()=>{
  const ui=mount(async()=>[30,50],{ios:true});
  const events=[{id:'a',latitude:44,longitude:26,live:false},{id:'b',latitude:44,longitude:26,live:true}];
  ui.render({events,selected:'a'});ui.load();await flush();ui.render();
  const pin=(id:string)=>ui.marker(id)?.children.props;
  assert.deepEqual(JSON.parse(JSON.stringify(pin('a'))),{selected:true,live:false,reducedMotion:false,visible:true});
  assert.equal(pin('b').selected,false);assert.equal(pin('b').live,true);
  const coordinates=Array.from(ui.marker('b').lngLat),offset=Array.from(ui.marker('b').offset);
  assert.deepEqual(offset,[0,pinRules.EVENT_MARKER_OFFSET_Y]);
  ui.render({selected:'b'});
  assert.equal(pin('b').selected,true);assert.equal(pin('b').live,true);
  assert.deepEqual(Array.from(ui.marker('b').lngLat),coordinates);
  assert.deepEqual(Array.from(ui.marker('b').offset),offset);
  ui.motion(true);assert.equal(pin('b').reducedMotion,true);
  ui.visibility(false);assert.equal(pin('b').visible,false);
  ui.visibility(true);ui.motion(false);
  const move=(zoom:number,bounds:number[])=>{ui.map().onRegionDidChange({nativeEvent:{zoom,center:[26,44],bounds}});ui.render();};
  move(18,[0,0,1,1]);assert.equal(pin('b').visible,false);
  move(18,[25,43,27,45]);assert.equal(pin('b').visible,true);
  move(12,[25,43,27,45]);assert.equal(ui.marker('b'),undefined,'A clustered pin unmounts');
  ui.unmount();
});

test('native map waits for load and catches a synchronous missing-handle exception', async()=>{
  let calls=0, unavailable=true;
  const ui=mount(()=>{calls++;if(unavailable)throw Error('NativeComponent ref is null, wait for the map being initialized');return Promise.resolve([10,20]);});
  assert.equal(calls,0,'Mount and selection do not project before the native map is ready');
  ui.map().onRegionIsChanging();await flush();assert.equal(calls,0);
  assert.doesNotThrow(ui.load);await flush();assert.ok(calls>0);assert.equal(latest(ui.points),null);
  unavailable=false;ui.map().onRegionIsChanging();await flush();
  assert.deepEqual(latest(ui.points),{x:10,y:20},'Projection recovers when the native handle becomes available');
  ui.unmount();
});

test('native map handles rejected projection and non-finite pixel coordinates', async()=>{
  let result=0;
  const ui=mount(()=>result===0?Promise.reject(Error('bridge unavailable')):Promise.resolve(result===1?[NaN,Infinity]:[7,9]));
  ui.load();await flush();assert.equal(latest(ui.points),null);
  result=1;ui.map().onRegionIsChanging();await flush();assert.equal(latest(ui.points),null);
  result=2;ui.map().onRegionIsChanging();await flush();assert.deepEqual(latest(ui.points),{x:7,y:9});
  ui.unmount();
});

test('a newer selection, deselection and unmount invalidate pending native projections', async()=>{
  const pending:((point:number[])=>void)[]=[];
  const ui=mount(()=>new Promise(resolve=>pending.push(resolve)));
  ui.load();const old=pending.splice(0);
  ui.render({selected:'b'});pending.pop()!([30,40]);await flush();
  for(const resolve of old)resolve([1,2]);await flush();
  assert.deepEqual(latest(ui.points),{x:30,y:40},'A stale selection cannot move the current card');
  ui.map().onRegionIsChanging();const beforeClear=pending.pop()!;
  ui.render({selected:null});beforeClear([3,4]);await flush();assert.equal(latest(ui.points),null);
  ui.render({selected:'a'});const afterUnmount=pending.pop()!;
  ui.unmount();const count=ui.points.length;afterUnmount([5,6]);await flush();assert.equal(ui.points.length,count);
});

test('map failure and retry ignore callbacks and results from the replaced native map', async()=>{
  const pending:((point:number[])=>void)[]=[];
  const ui=mount(()=>new Promise(resolve=>pending.push(resolve)));
  ui.load();const old=ui.map(),oldResults=pending.splice(0);
  old.onDidFailLoadingMap();ui.render();ui.retry();
  old.onDidFinishLoadingMap();old.onRegionIsChanging();
  assert.equal(pending.length,0,'A retired load event cannot mark the new map ready');
  for(const resolve of oldResults)resolve([1,2]);await flush();assert.equal(latest(ui.points),null);
  ui.load();pending.at(-1)!([50,60]);await flush();assert.deepEqual(latest(ui.points),{x:50,y:60});
  ui.unmount();
});

test('a containing map screen owns the single notice while the native renderer stays mounted', ()=>{
  const changes:boolean[]=[];
  const ui=mount(async()=>[10,20]);
  ui.render({onErrorChange:(failed:boolean)=>changes.push(failed)});
  assert.deepEqual(changes,[false]);
  ui.map().onDidFailLoadingMap();ui.render();
  assert.deepEqual(changes,[false,true]);
  assert.equal(ui.hasLocalFailure(),false,'The parent notice must not be duplicated by the renderer');
  assert.equal(typeof ui.map().onRegionDidChange,'function','The map and its native callbacks stay present');
  ui.load();
  assert.deepEqual(changes,[false,true,false],'Successful loading clears the parent notice');
  ui.unmount();
});

test('the installed iOS map refocuses the latest card if its pin ends up outside the visible map', async()=>{
  let visible = false;
  const ui=mount(async()=>visible?[195,340]:[195,-120],{ios:true});
  ui.map().onLayout({nativeEvent:{layout:{width:390,height:844}}});
  ui.load();
  ui.render({selected:'b',focus:{id:'b',revision:1},attributionBottom:240});
  ui.render({selected:'a',focus:{id:'a',revision:2}});
  assert.deepEqual(ui.cameraStops.map(stop=>Array.from(stop.center)),[[27,45],[26,44]]);
  ui.runFocusChecks();await flush();
  assert.deepEqual(ui.cameraStops.map(stop=>Array.from(stop.center)),[[27,45],[26,44],[26,44]]);
  ui.runFocusChecks();await flush();
  assert.equal(ui.cameraStops.length,3,'Only one correction, and only for the latest destination');

  visible=true;
  ui.render({selected:'b',focus:{id:'b',revision:3}});
  ui.runFocusChecks();await flush();
  assert.equal(ui.cameraStops.length,4,'A visible pin does not need a second camera movement');

  visible=false;
  ui.render({selected:'a',focus:{id:'a',revision:4}});
  ui.map().onRegionWillChange({nativeEvent:{userInteraction:true}});
  ui.runFocusChecks();await flush();
  assert.equal(ui.cameraStops.length,5,'Dragging the map manually cancels a pending check');
  ui.render({selected:'b',focus:{id:'a',revision:5}});
  assert.equal(ui.cameraStops.length,5,'A stale focus command cannot move the map away from the tapped pin');
  ui.unmount();
});
