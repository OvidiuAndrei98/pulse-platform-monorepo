import * as venueGeometry from '@packages/app-core/maps/venues';
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import * as geometry from '@packages/app-core/maps/geometry';
import * as discoveryMarkers from '@packages/app-core/maps/discoveryMarkers';
import * as pinRules from '../src/map/liveEventPin';

// Run the actual component's effects and native callbacks. The bridge can throw
// before it returns a promise, just like MapLibre's findNodeHandle(ref).
const cameraEvent={nativeEvent:{zoom:18,center:[26,44],bounds:[25,43,27,45]}};

function mount(project: (coordinate: number[]) => Promise<number[]>, options: { ios?: boolean; unproject?:(pixel:number[])=>Promise<number[]>; hitVenues?: string[]; initialZoom?:number } = {}) {
  const slots: any[] = [], effects: (() => void)[] = [], points: any[] = [];
  const frames=new Map<number,()=>unknown>();let sequence=0,clock=0;
  const checks = new Set<() => void>(), cameraStops: any[] = [], groups: string[][] = [], fronts:(string|undefined)[]=[];
  let cursor = 0, tree: any;
  let motionChanged: (value: boolean) => void = () => {};
  let pinVisible = true;
  const eases:any[]=[],nativeMoves:any[]=[];const selections:(string|null)[]=[];
  class Scalar {
    constructor(public value:number){}
    setValue(value:number){this.value=value;}
    interpolate(){const source=this;return {get value(){return Math.max(0,Math.min(1,(source.value-.5)/.38));}};}
  }
  const animated={View:'AnimLayer',Value:Scalar};
  const native = { project, unproject:options.unproject, queryRenderedFeatures:async()=>options.hitVenues?.map(venue=>({properties:{venue,part:'facade'}}))??[] }, camera = { easeTo(stop:unknown) {eases.push(stop);}, flyTo(stop: unknown) { cameraStops.push(stop); }, async setStop(stop: unknown) { cameraStops.push(stop); } };
  const props: any = { events: [{id:'a',latitude:44,longitude:26}, {id:'b',latitude:45,longitude:27}],
    center:{latitude:44,longitude:26}, zoom:options.initialZoom??18, location:null, selected:'a',
    onGroup:(ids:string[],front?:string)=>{groups.push(ids);fronts.push(front);}, onSelect:(id:string|null)=>selections.push(id), onViewport() {}, onSelectedPoint:(point: any)=>points.push(point) };
  function hookMemo(factory:()=>unknown, deps: unknown[]) {
    const i=cursor++, old=slots[i];
    if(!old||deps.some((value,n)=>!Object.is(value,old.deps[n]))) slots[i]={value:factory(),deps};
    return slots[i].value;
  }
  const deps: Record<string, any> = {
    react:{...React,
      useRef:(value:unknown)=>slots[cursor++]??={current:value},
      useMemo:hookMemo,
      useState:(value:any)=>{const i=cursor++;slots[i]??={value:typeof value==='function'?value():value};return[slots[i].value,(next:any)=>{slots[i].value=typeof next==='function'?next(slots[i].value):next;}];},
      useEffect:(effect:()=>unknown, deps:unknown[])=>{
        const i=cursor++, old=slots[i];
        if(!old||deps.some((value,n)=>!Object.is(value,old.deps[n]))) effects.push(()=>{
          old?.cleanup?.();slots[i]={deps,cleanup:effect()};
        });
      },
    },
    'react-native':{Animated:animated,useWindowDimensions:()=>({fontScale:1}),Platform:{OS:options.ios?'ios':'android'},AccessibilityInfo:{isReduceMotionEnabled:async()=>false,addEventListener:(_name:string,handler:typeof motionChanged)=>{motionChanged=handler;return{remove(){}};}},StyleSheet:{absoluteFill:{},create:(v:any)=>v},View:'View'},
    '@maplibre/maplibre-react-native':{Map:'Map',Camera:'Camera',Marker:'Marker',GeoJSONSource:'Source',Layer:'Layer'},
    'lucide-react-native':{MapPin:'MapPin'},
    '@packages/app-core/events/map/openFreeMapDark.json':{},
    '@packages/app-core/maps/venues':venueGeometry, '@packages/app-core/maps/geometry':geometry, '@packages/app-core/maps/discoveryMarkers':discoveryMarkers,
    '../usePreferences':{usePreferences:()=>({copy:(key:string,args?:{count:number;liveCount:number})=>args?args.count+' events'+(args.liveCount===undefined?'':', '+args.liveCount+' LIVE'):key})},
    '../ui/Text':{Text:'Text'},'../ui/common':{Feedback:'Feedback'},'../ui/theme':{colors:{}},
    '../data/events':{isLive:(event: {live?:boolean})=>!!event.live},
    './MapCluster':{MapCluster:'MapCluster'},'./IosEventPin':{IosEventPin:'IosEventPin'},'./liveEventPin':pinRules,'./useIosMapPinVisibility':{useIosMapPinVisibility:()=>pinVisible},
  };
  deps.react.useLayoutEffect=deps.react.useEffect;
  const module={exports:{} as any};
  const code=transformSync(readFileSync(new URL('../src/map/EventMapNative.tsx',import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'transform'}).code;
  runInNewContext(code,{performance:{now:()=>clock},module,exports:module.exports,require:(id:string)=>{assert.ok(id in deps,id);return deps[id];},
    requestAnimationFrame:(callback:()=>unknown)=>{frames.set(++sequence,callback);return sequence;},
    cancelAnimationFrame:(id:number)=>frames.delete(id),
    setTimeout:(check:()=>void)=>{checks.add(check);return check;},clearTimeout:(check:()=>void)=>checks.delete(check)});
  function elements(node:any):any[]{return Array.isArray(node)?node.flatMap(elements):React.isValidElement(node)?[node,...elements((node.props as any).children)]:[];}
  const render=(patch={})=>{
    Object.assign(props,patch);cursor=0;tree=module.exports.EventMapNative(props);
    for(const element of elements(tree))if(element.type==='Map'||element.type==='Camera')element.props.ref.current=element.type==='Map'?native:camera;
    for(const element of elements(tree))if(element.type==='Marker' && element.props.ref){
      element.props.ref({getAnimatableRef:()=>({setNativeProps:(patch:unknown)=>nativeMoves.push({id:element.props.id,patch})})});
    }
    while(effects.length)effects.shift()!();
  };
  const frame=(elapsed=16)=>{clock+=elapsed;for(const [id,cb] of [...frames]){frames.delete(id);void cb();}};
  const map=()=>elements(tree).find(el=>el.type==='Map').props;
  const load=()=>{map().onDidFinishLoadingMap();render();};
  const retry=()=>{elements(tree).find(el=>el.type==='Feedback').props.retry();render();};
  const unmount=()=>{for(const slot of slots)if(typeof slot?.cleanup==='function')slot.cleanup();};
  render();
  return{render,map,load,retry,selections,nativeMoves,
    models:()=>elements(tree).find(el=>el.type==='Source')?.props.data.features??[],
    touch:(x:number,y:number)=>tree.props.onTouchStartCapture({nativeEvent:{touches:[{}],pageX:x,pageY:y}}),fronts,ghosts:()=>elements(tree).filter(el=>el.props.testID==="map-retiring-marker"),active:()=>elements(tree).filter(el=>el.type==='Marker'&&el.props.id!=='user-location').map(el=>el.props),layers:()=>elements(tree).filter(el=>el.type==='AnimLayer'),unmount,points,cameraStops,eases,groups,frame,runFocusChecks:()=>{for(const check of [...checks]){checks.delete(check);check();}},
    marker:(id:string)=>{const marker=elements(tree).find(el=>el.type==='Marker'&&el.props.id===id)?.props;
      return marker && {...marker,children:marker.children.props.children,artwork:marker.children};},
    motion:(value:boolean)=>{motionChanged(value);render();},visibility:(value:boolean)=>{pinVisible=value;render();},
    hasLocalFailure:()=>elements(tree).some(el=>el.type==='Feedback')};
}
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const latest=(points:any[])=>JSON.parse(JSON.stringify(points.at(-1)));

test('colocated events have independent native buttons, ground slots, LIVE state and card identity',async()=>{
  let x=180;
  const anchor={latitude:44.4256454,longitude:26.1036792};
  const pool='88f279ab-23e5-495c-add2-21af2b59cac1', after='aafb7098-db23-43ac-b91e-2ec6772179e9';
  let scale=400000;
  const ui=mount(async([longitude,latitude])=>[x+(longitude!-anchor.longitude)*scale,300+(anchor.latitude-latitude!)*scale],{ios:true});
  ui.map().onLayout({nativeEvent:{layout:{width:390,height:844}}});
  ui.render({center:anchor,selected:after,events:[{...anchor,id:after,title:'AFTER DARK',live:true},{...anchor,id:pool,title:'POOL PARTY'}]});
  ui.load();ui.frame();await flush();ui.render();
  const a=ui.marker('event:'+after), b=ui.marker('event:'+pool);
  assert.equal(ui.active().length,2);
  assert.equal(a.children.type,'IosEventPin');assert.equal(b.children.type,'IosEventPin');
  assert.equal(a.children.props.live,true);assert.equal(b.children.props.live,false);
  assert.equal(a.accessibilityLabel,'AFTER DARK, common.liveNow');assert.equal(b.accessibilityLabel,'POOL PARTY');
  assert.equal(a.selected,true);assert.equal(b.selected,false);
  assert.equal(a.offset[0],0);
  assert.equal(b.offset[0],0);
  assert.ok(a.lngLat[0]>anchor.longitude && b.lngLat[0]<anchor.longitude);
  for(const marker of [a,b]) marker.onPress({stopPropagation(){}});
  assert.deepEqual(ui.fronts,[after,pool]);
  assert.ok(ui.groups.every(ids=>ids.length===2));
  assert.equal(ui.cameraStops.length,0);
  ui.render({selected:pool});
  assert.equal(ui.marker(b.id).selected,true);assert.equal(ui.marker(a.id).selected,false);
  assert.deepEqual(Array.from(ui.marker(b.id).offset),Array.from(b.offset));
  x=190;scale*=2;
  ui.map().onRegionIsChanging({nativeEvent:{...cameraEvent.nativeEvent,center:[anchor.longitude,anchor.latitude],zoom:19}});
  ui.frame();await flush();ui.render();
  assert.deepEqual(Array.from(ui.marker(a.id).lngLat),Array.from(a.lngLat));
  assert.deepEqual(Array.from(ui.marker(b.id).lngLat),Array.from(b.lngLat));
  ui.unmount();
});

test('LIVE motion follows visibility and accessibility while selection keeps its geographic tip', async()=>{
  const ui=mount(async([lon])=>[(lon!-26)*200,50],{ios:true});
  const events=[{id:'a',latitude:44,longitude:26},{id:'b',latitude:44,longitude:27,live:true}];
  ui.render({events,selected:'a'});ui.load();ui.frame();await flush();ui.render();
  const pin=(id:string)=>ui.marker('event:'+id)?.children.props;
  assert.equal(pin('a').selected,true);assert.equal(pin('a').live,false);assert.equal(pin('a').visible,true);
  assert.equal(pin('b').selected,false);assert.equal(pin('b').live,true);
  const marker=()=>ui.marker('event:b'), coordinates=Array.from(marker().lngLat),offset=Array.from(marker().offset);
  assert.deepEqual(offset,[0,pinRules.IOS_EVENT_PIN_OFFSET_Y]);
  ui.render({selected:'b'});
  assert.equal(pin('b').selected,true);assert.deepEqual(Array.from(marker().lngLat),coordinates);
  assert.deepEqual(Array.from(marker().offset),offset);
  ui.motion(true);assert.equal(pin('b').reducedMotion,true);
  ui.visibility(false);assert.equal(pin('b').visible,false);
  ui.visibility(true);ui.motion(false);
  const move=async(bounds:number[])=>{ui.map().onRegionDidChange({nativeEvent:{zoom:18,center:[26,44],bounds}});ui.frame();await flush();ui.render();};
  await move([0,0,1,1]);assert.equal(pin('b'),undefined);
  await move([25,43,27,45]);assert.equal(pin('b').visible,true);
  ui.unmount();
});

test('native map waits for load and catches a synchronous missing-handle exception', async()=>{
  let calls=0, unavailable=true;
  const ui=mount(()=>{calls++;if(unavailable)throw Error('NativeComponent ref is null, wait for the map being initialized');return Promise.resolve([10,20]);});
  assert.equal(calls,0,'Mount and selection do not project before the native map is ready');
  ui.map().onRegionIsChanging(cameraEvent);ui.frame();await flush();assert.equal(calls,0);
  assert.doesNotThrow(ui.load);ui.frame();await flush();assert.ok(calls>0);assert.equal(latest(ui.points),null);
  unavailable=false;ui.map().onRegionIsChanging(cameraEvent);ui.frame();await flush();
  assert.deepEqual(latest(ui.points),{x:10,y:20},'Projection recovers when the native handle becomes available');
  ui.unmount();
});

test('native map handles rejected projection and non-finite pixel coordinates', async()=>{
  let result=0;
  const ui=mount(()=>result===0?Promise.reject(Error('bridge unavailable')):Promise.resolve(result===1?[NaN,Infinity]:[7,9]));
  ui.load();ui.frame();await flush();assert.equal(latest(ui.points),null);
  result=1;ui.map().onRegionIsChanging(cameraEvent);ui.frame();await flush();assert.equal(latest(ui.points),null);
  result=2;ui.map().onRegionIsChanging(cameraEvent);ui.frame();await flush();assert.deepEqual(latest(ui.points),{x:7,y:9});
  ui.unmount();
});

test('a newer selection, deselection and unmount invalidate pending native projections', async()=>{
  const pending:((point:number[])=>void)[]=[];
  const ui=mount(()=>new Promise(resolve=>pending.push(resolve)));
  ui.load();ui.frame();const old=pending.splice(0);
  ui.render({selected:'b'});pending.pop()!([30,40]);await flush();
  for(const resolve of old)resolve([1,2]);await flush();
  assert.deepEqual(latest(ui.points),{x:30,y:40},'A stale selection cannot move the current card');
  ui.map().onRegionIsChanging(cameraEvent);ui.frame();const beforeClear=pending.pop()!;
  ui.render({selected:null});beforeClear([3,4]);await flush();assert.equal(latest(ui.points),null);
  ui.render({selected:'a'});const afterUnmount=pending.pop()!;
  ui.unmount();const count=ui.points.length;afterUnmount([5,6]);await flush();assert.equal(ui.points.length,count);
});

test('map failure and retry ignore callbacks and results from the replaced native map', async()=>{
  const pending:((point:number[])=>void)[]=[];
  const ui=mount(()=>new Promise(resolve=>pending.push(resolve)));
  ui.load();const old=ui.map(),oldResults=pending.splice(0);
  old.onDidFailLoadingMap();ui.render();ui.retry();
  old.onDidFinishLoadingMap();old.onRegionIsChanging(cameraEvent);ui.frame();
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


test('a perspective camera projects a dense set in four native calls and coalesces camera updates',async()=>{
  const center=geometry.project({latitude:44,longitude:26},18);
  let bearing=.35,calls=0;
  const screen=([longitude,latitude]:number[])=>{
    const ground=geometry.project({longitude:longitude!,latitude:latitude!},18);
    const x=ground.x-center.x,y=ground.y-center.y;
    const rx=x*Math.cos(bearing)-y*Math.sin(bearing),ry=x*Math.sin(bearing)+y*Math.cos(bearing);
    const depth=1+ry*.0015;
    return {x:195+rx/depth,y:360+ry*.73/depth};
  };
  const events=Array.from({length:24},(_,i)=>({
    id:'v'+String(i).padStart(2,'0'), ...geometry.unproject({x:center.x+((i%6)-3)*57,y:center.y+(Math.floor(i/6)-2)*67},18),
  }));
  const ui=mount(async coordinate=>{calls++;const {x,y}=screen(coordinate);return [x,y];});
  ui.render({events,selected:null});ui.load();ui.frame();await flush();ui.render();
  assert.equal(calls,4);
  const sites=discoveryMarkers.mapSites(events);
  const expected=(previous:Map<string,string>)=>discoveryMarkers.layoutMarkers(
    sites,site=>screen([site.longitude,site.latitude]),18,previous,()=>false);
  let layout=expected(new Map());
  const verify=()=>{
    for(const group of layout.markers){
      const drawn=ui.marker(group.key);assert.ok(drawn,group.key);
      assert.equal(drawn.children.props.count??1,group.events.length,group.key);
    }
    for(const site of sites)if(!layout.markers.some(group=>group.key===site.key))assert.equal(ui.marker(site.key),undefined);
  };
  verify();
  bearing=-.48;
  for(let i=0;i<24;i++)ui.map().onRegionIsChanging(cameraEvent);
  assert.equal(calls,4);
  ui.frame();await flush();ui.render();
  assert.equal(calls,8);
  ui.frame(240);ui.render();layout=expected(layout.membership);verify();ui.unmount();
});

test('a local card moves the camera only by the distance to the visible area and a new gesture cancels pending focus',async()=>{
  let x=195;
  const unprojects:number[][]=[];
  const ui=mount(async([longitude])=>longitude===26?[195,422]:[x,350],{ios:true,unproject:async pixel=>{unprojects.push(Array.from(pixel));return [26.998,45];}});
  ui.map().onLayout({nativeEvent:{layout:{width:390,height:844}}});
  ui.load();
  const baseline=ui.eases.length;
  ui.render({focus:{id:'a',revision:1,visibleOnly:true},attributionBottom:240});
  await flush();assert.equal(ui.eases.length,baseline);assert.equal(ui.cameraStops.length,0);
  x=381;
  ui.render({selected:'b',focus:{id:'b',revision:2,visibleOnly:true}});
  await flush();
  assert.equal(ui.eases.length,baseline+1);
  assert.equal(ui.eases.at(-1).zoom,undefined);assert.equal(ui.eases.at(-1).pitch,undefined);
  assert.ok(Math.abs(ui.eases.at(-1).center[0]-26.002)<1e-8 && Math.abs(ui.eases.at(-1).center[1]-44)<1e-8);
  assert.deepEqual(unprojects,[[390-34,350]]);
  ui.render({selected:'a',focus:{id:'a',revision:3,visibleOnly:true}});
  ui.map().onRegionWillChange({nativeEvent:{userInteraction:true}});
  await flush();assert.equal(ui.eases.length,baseline+1);
  ui.unmount();
});


test('a large overlapping group samples one camera plane, keeps accessible counts, and ignores a retired press',async()=>{
  let calls=0;
  const ui=mount(async([longitude,latitude])=>{calls++;return [195+(longitude!-26)*5,350+(44-latitude!)*5];});
  const events=Array.from({length:107},(_,i)=>({id:'event-'+i,title:'Event '+i,latitude:44,longitude:26,live:i<53}));
  ui.map().onLayout({nativeEvent:{layout:{width:390,height:844}}});
  ui.render({events,selected:null,layoutBottom:250});ui.load();ui.frame();await flush();ui.render();
  assert.equal(calls,4);
  const marker=ui.marker(ui.active()[0]?.id);
  assert.equal(marker.children.type,'MapCluster');assert.equal(marker.children.props.count,107);
  assert.equal(marker.accessibilityLabel,'107 events, 53 LIVE. eventMap.openVenue');
  marker.onPress({stopPropagation(){}});
  assert.equal(ui.groups[0]?.length,107);
  assert.equal(ui.cameraStops.length,0);
  ui.render({events:[]});ui.frame();await flush();ui.render();
  assert.equal(ui.marker(ui.active()[0]?.id),undefined);
  marker.onPress({stopPropagation(){}});
  assert.equal(ui.groups.length,1);
  ui.unmount();
});


test('pinch hands interaction over once and finishes without another camera sample',async()=>{
  let scale=20;
  const ui=mount(async([longitude,latitude])=>[180+(longitude!-26)*scale/.001,310+(44-latitude!)*100_000],{ios:true});
  ui.render({events:[{id:'a',latitude:44,longitude:26},{id:'b',latitude:44,longitude:26.001}],selected:null});
  const move=async(zoom:number)=>{ui.map().onRegionIsChanging({nativeEvent:{...cameraEvent.nativeEvent,zoom}});ui.frame();await flush();ui.render();};
  ui.load();ui.frame();await flush();ui.render();
  assert.equal(ui.active().length,1);
  const parent=ui.active()[0];
  scale=70;await move(18.2);assert.equal(ui.active()[0].id,parent.id);
  ui.frame(100);ui.render();
  assert.equal(ui.active().length,2);assert.ok(ui.active().every(marker=>marker.accessibilityRole==='button'));
  const child=ui.marker('event:b'),mid=child.lngLat[0];
  assert.ok(mid>parent.lngLat[0] && mid<26.001);
  ui.touch(180+(mid-26)*scale/.001+child.offset[0],310+child.offset[1]);
  scale=20;await move(18.1);
  ui.frame(230);ui.render();assert.equal(ui.active()[0].id,parent.id);
  assert.equal(ui.ghosts().length,0);
  parent.onPress({stopPropagation(){}});assert.deepEqual(ui.selections,['b'],'A tap spanning handoff keeps the original event');
  scale=70;await move(18.25);ui.frame(240);ui.render();
  assert.equal(ui.active().length,2);assert.ok(Math.abs(ui.marker('event:b').lngLat[0]-26.001)<1e-8);
  assert.equal(ui.ghosts().length,0);
  scale=20;await move(18.1);ui.motion(true);ui.render();
  assert.equal(ui.active().length,1);assert.equal(ui.ghosts().length,0);
  ui.unmount();
});

test('filtering colocated events keeps the surviving native display position',async()=>{
  const ui=mount(async([longitude,latitude])=>[180+(longitude!-26)*800000,260+(44-latitude!)*800000],{ios:true});
  const events=['a','b','c'].map(id=>({id,title:'Party '+id,latitude:44,longitude:26}));
  ui.map().onLayout({nativeEvent:{layout:{width:390,height:844}}});
  ui.render({events,selected:'a'});ui.load();ui.frame();await flush();ui.render();
  const original=Array.from(ui.marker('event:a').lngLat);
  ui.render({events:[events[0]],scope:'filtered'});ui.frame();await flush();ui.render();
  assert.equal(ui.active().length,1);
  assert.deepEqual(Array.from(ui.active()[0].lngLat),original);
  ui.frame(200);ui.render();
  assert.deepEqual(Array.from(ui.active()[0].lngLat),original);
  ui.render({events,scope:'all'});ui.frame();await flush();ui.render();
  assert.deepEqual(Array.from(ui.marker('event:a').lngLat),original);
  ui.unmount();
});

test('native gesture reversal discards a pending projection from the previous zoom direction',async()=>{
  let separation=20,stall=false;
  const waiting:(()=>void)[]=[];
  const ui=mount(async([longitude,latitude])=>{
    const point=[180+(longitude!-26)*separation/.001,310+(44-latitude!)*100_000];
    if(stall)await new Promise<void>(resolve=>waiting.push(resolve));
    return point;
  });
  const move=(zoom:number)=>ui.map().onRegionIsChanging({nativeEvent:{...cameraEvent.nativeEvent,zoom}});
  ui.render({events:[{id:'a',latitude:44,longitude:26},{id:'b',latitude:44,longitude:26.001}],selected:null});
  ui.load();ui.frame();await flush();ui.render();assert.equal(ui.active().length,1);
  stall=true;separation=100;move(18.25);ui.frame();assert.equal(waiting.length,4);
  separation=20;move(18.10);stall=false;for(const done of waiting)done();await flush();ui.render();
  assert.equal(ui.active().length,1,'Late split from the abandoned direction cannot be presented');
  ui.frame();await flush();ui.render();assert.equal(ui.active().length,1);
  separation=100;move(18.35);ui.frame();await flush();ui.frame(230);ui.render();assert.equal(ui.active().length,2);
  ui.unmount();
});

test('native taps at the reference gap select distinct events even with the same venue ID',async()=>{
  // Reference edge gap / pin width = 82 / 28. The native shape fills 22 SVG units.
  const width=pinRules.IOS_EVENT_PIN_WIDTH*22/32,spacing=width*(1+82/28);
  const ui=mount(async([lon,lat])=>[180+(lon!-26)*spacing/.001,300+(44-lat!)*100_000]);
  ui.render({events:[{id:'a',latitude:44,longitude:26,googlePlaceId:'same'},{id:'b',latitude:44,longitude:26.001,googlePlaceId:'same'}]});
  ui.load();ui.frame();await flush();ui.frame(230);ui.render();assert.equal(ui.active().length,2);
  for(const marker of ui.active())marker.onPress({stopPropagation(){},nativeEvent:{point:[180+(marker.lngLat[0]-26)*spacing/.001,300+pinRules.IOS_EVENT_PIN_OFFSET_Y]}});
  assert.deepEqual([...ui.selections].sort(),['a','b']);
  assert.equal(ui.groups.length,0);assert.equal(ui.cameraStops.length,0);ui.unmount();
});

test('iOS ambiguous touches use actual finger position and expose only local events across branches',async()=>{
  const screen=([lon,lat]:number[])=>[50+(lon!-26)*10000,300+(44-lat!)*10000];
  const ui=mount(async coord=>screen(coord),{ios:true});
  ui.render({events:[0,22,44,400].map((x,i)=>({id:['a','b','c','far'][i],title:'Party '+i,longitude:26+x/10000,latitude:44})),selected:null});
  ui.load();ui.frame();await flush();ui.render();
  const local=ui.active().filter(m=>screen(m.lngLat)[0]!<200);assert.equal(local.length,2);
  const x=(screen(local[0].lngLat)[0]!+screen(local[1].lngLat)[0]!)/2;
  ui.touch(x,293);
  // UIKit returns the annotation anchor even when the finger is on its edge.
  local[0].onPress({stopPropagation(){},nativeEvent:{point:screen(local[0].lngLat)}});
  assert.deepEqual(Array.from(ui.groups[0]!).sort(),['a','b','c']);assert.equal(ui.cameraStops.length,0);
  ui.unmount();
});

test('gesture camera 12 → 18 → pan → 12 compiles only visible clubs and gives pins back without another ease',async()=>{
 const ui=mount(async([lon])=>[(lon!-26)*200,40],{hitVenues:['west'],initialZoom:12});
 const design={...venueGeometry.defaultDesign(),confirmed:true};
 const rows=['west','east'].map((venueId,i)=>({
  id:'event-'+venueId,venueId,latitude:44,longitude:26+i,title:venueId,venueDesign:design,
  startTime:'2026-01-01T00:00:00Z',endTime:'2026-01-03T00:00:00Z',status:'published'
 }));
 ui.render({events:rows,zoom:12,now:Date.parse('2026-01-02T00:00:00Z'),selected:null});
 ui.load();ui.frame();await flush();ui.render();
 const commands=ui.eases.length;
 const update=async(zoom:number,lon:number)=>{
  ui.map().onRegionIsChanging({nativeEvent:{center:[lon,44],zoom,bounds:[lon-.05,43.95,lon+.05,44.05]}});
  ui.frame();await flush();ui.render();
 };
 assert.equal(ui.models().length,0);
 await update(18,26);
 assert.ok(ui.models().length>0);
 assert.ok(ui.models().every((f:any)=>f.properties.venue==='west'));
 assert.ok(ui.marker('venue:west'),'pin remains available while source loads');
 ui.map().onDidFinishRenderingFrameFully();ui.render();
 assert.equal(ui.marker('venue:west'),undefined);
 ui.map().onPress({nativeEvent:{point:[0,40]}});await flush();
 assert.deepEqual(ui.selections,['event-west']);
 await update(18,27);
 assert.ok(ui.models().length>0&&ui.models().every((f:any)=>f.properties.venue==='east'));
 await update(12,27);
 assert.equal(ui.models().length,0);
 assert.ok(ui.marker('venue:east'));
 assert.equal(ui.eases.length,commands);
 ui.unmount();
});
