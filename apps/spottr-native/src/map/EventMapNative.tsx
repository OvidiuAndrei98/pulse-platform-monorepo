import {compileVenues,buildingMix,confirmedVenueId} from '@packages/app-core/maps/venues';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { MapRef, CameraRef, MarkerRef, StyleSpecification, ViewState } from '@maplibre/maplibre-react-native';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';
import { usePreferences } from '../usePreferences';
import { Feedback } from '../ui/common';
import { colors } from '../ui/theme';
import { isLive } from '../data/events';
import { validCoordinate, project, unproject, type Coordinate } from '@packages/app-core/maps/geometry';
import { mapSites, createMapDisplaySlots, indexMapSites, layoutMarkers, createMarkerMotion, frontMapEvent, mapPointKey, mapHitEvents, type MarkerMotionFrame, type MapSite, type DiscoveryMarker } from '@packages/app-core/maps/discoveryMarkers';
import type { EventMapProps } from './types';
import { IosEventPin } from './IosEventPin';
import { MapCluster } from './MapCluster';
import { MAP_MARKER_HIT_SIZE, IOS_EVENT_PIN_OFFSET_Y, pinIsInViewport, type PinViewport } from './liveEventPin';
import { useIosMapPinVisibility } from './useIosMapPinVisibility';



type NativeEvent = EventMapProps['events'][number];
type NativeSite = MapSite<NativeEvent>;
type Pixel = {x:number;y:number};

// The ground plane in this Mercator style projects by one perspective matrix.
// Four bridge calls sample the actual camera, including bearing, pitch and padding.
async function sampleCamera(view:MapRef, center:Coordinate, zoom:number) {
  const origin=project(center,zoom), step=64;
  const corner=(dx:number,dy:number):[number,number]=>{
    const pos=unproject({x:origin.x+dx*step,y:origin.y+dy*step},zoom);
    return [((pos.longitude+540)%360)-180,pos.latitude];
  };
  const [a,b,c,d]=await Promise.all([
    view.project(corner(0,0)), view.project(corner(1,0)),
    view.project(corner(1,1)), view.project(corner(0,1)),
  ]);
  const bx=b[0]-c[0], by=b[1]-c[1], dx=d[0]-c[0], dy=d[1]-c[1];
  const sx=a[0]-b[0]+c[0]-d[0], sy=a[1]-b[1]+c[1]-d[1];
  const determinant=bx*dy-dx*by;
  if (!Number.isFinite(determinant) || Math.abs(determinant)<.000001) return;
  const g=(sx*dy-dx*sy)/determinant, h=(bx*sy-sx*by)/determinant;
  const world=256*2**zoom;
  const at=(site:Coordinate,anchor=origin,scale=1):Pixel|undefined=>{
    const point=project(site,zoom), vx=point.x-anchor.x;
    const u=(vx-world*Math.round(vx/world))*scale/step, v=(point.y-anchor.y)*scale/step;
    const w=1+g*u+h*v;
    if(w<=0)return;
    return {
      x:(a[0]+((1+g)*b[0]-a[0])*u+((1+h)*d[0]-a[0])*v)/w,
      y:(a[1]+((1+g)*b[1]-a[1])*u+((1+h)*d[1]-a[1])*v)/w,
    };
  };
  return {at,origin:a};
}

async function projectSites(view:MapRef, sites:NativeSite[], center:Coordinate, zoom:number) {
  const first=sites[0];
  if(!first)return {pixel:(_site:NativeSite)=>undefined,sample:undefined};
  if(sites.every(site=>site.latitude===first.latitude && site.longitude===first.longitude)){
    const [x,y]=await view.project([first.longitude,first.latitude]);
    return {pixel:(_site:NativeSite)=>({x,y}),sample:undefined};
  }
  const sample=await sampleCamera(view,center,zoom);
  if(sample)return {pixel:(site:NativeSite)=>sample.at(site),sample};
  const points=new Map(await Promise.all(sites.map(async site=>{
    const [x,y]=await view.project([site.longitude,site.latitude]);
    return [site.key,{x,y}] as const;
  })));
  return {pixel:(site:NativeSite)=>points.get(site.key),sample:undefined};
}

function expansionZoom(
  cameraPlane:Awaited<ReturnType<typeof sampleCamera>>, marker:DiscoveryMarker<NativeEvent>, currentZoom:number,
  size:{width:number;height:number}, top:number, bottom:number, fontScale:number, obstacles:EventMapProps['obstacles'], now?:number,
){
  if(marker.expansion===null || currentZoom>=20 || !cameraPlane || marker.sites.every(site=>site.longitude===marker.longitude && site.latitude===marker.latitude))return;
  const anchor=project(marker,currentZoom);
  const midX=size.width/2, midY=(size.height+top-bottom)/2;
  const first=marker.sites[0]!.canonical;
  const oneAnchor=marker.sites.every(site=>site.canonical.latitude===first.latitude && site.canonical.longitude===first.longitude);
  for(let zoom=marker.expansion;;zoom=Math.min(20,zoom+.5)){
    const scale=2**(zoom-currentZoom);
    const pixel=(site:Coordinate)=>{
      const result=cameraPlane.at(site,anchor,scale);
      return result && {x:result.x-cameraPlane.origin[0]+midX,y:result.y-cameraPlane.origin[1]+midY};
    };
    const layout=layoutMarkers(marker.sites,pixel,zoom,new Map(marker.sites.map(s=>[s.key,marker.key])),e=>isLive(e,now),fontScale);
    const visible=layout.markers.filter(group=>{
      const point=pixel(group);
      if (!point) return false;
      const {x,y}=point;
      return x>=24 && x<=size.width-24 && y>=top+24 && y<=size.height-bottom &&
        !obstacles?.some(box=>x+22>box.left && x-22<box.right && y+22>box.top && y-(group.liveCount?52:36)<box.bottom);
    });
    if(oneAnchor ? visible.length===marker.events.length : visible.length>1)return zoom;
    if(zoom>=20)return;
  }
}

function paddedViewport(bounds:PinViewport | undefined):PinViewport | undefined {
  if(!bounds)return;
  const [west,south,east,north]=bounds;
  const dx=((east>=west?east-west:east+360-west))*.25, dy=(north-south)*.25;
  return [west-dx,south-dy,east+((east<west)?360:0)+dx,north+dy];
}

type NativeMarker = DiscoveryMarker<NativeEvent>;
type Frame = MarkerMotionFrame<NativeMarker>;
function bindFrame(frame:Frame) {
  const opacity=new Animated.Value(frame.opacity);
  return {frame,opacity,
    ref:null as MarkerRef|null,x:new Animated.Value(0),y:new Animated.Value(0)};
}

export function EventMapNative(props: EventMapProps) {
  // EventMap checks the binary before mounting this renderer. Keep the native
  // package out of module evaluation too: refreshing an unused renderer must
  // not initialize enforcing TurboModules in Expo Go.
  const { Map: MapView, Camera, Marker,GeoJSONSource,Layer } = require('@maplibre/maplibre-react-native') as typeof import('@maplibre/maplibre-react-native');
  const {copy}=usePreferences();
  const {fontScale,width:windowWidth,height:windowHeight}=useWindowDimensions();
  const map=useRef<MapRef>(null),camera=useRef<CameraRef>(null),latest=useRef(props);latest.current=props;
  const [ready,setReady]=useState(false),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  const size=useRef({width:windowWidth??0,height:windowHeight??0}), cameraIntent=useRef(0);
  const surface=useRef<React.ComponentRef<typeof View>>(null),surfaceOrigin=useRef({x:0,y:0});
  const nativeTouch=useRef<{point:[number,number];releasedAt?:number;cancelled:boolean;scope?:string;events:NativeEvent[];targets:NativeMarker[]}|null>(null);
  useEffect(()=>{props.onErrorChange?.(failed);},[failed,props.onErrorChange]);
  const reduced=useRef(false),revision=useRef(0),nativeReady=useRef(false),mounted=useRef(true),activeAttempt=useRef(0);
  const ios = Platform.OS === 'ios';
  const [pinReduced, setPinReduced] = useState(true);
  const pinVisible = useIosMapPinVisibility() && ready;
  useEffect(()=>{
    mounted.current=true;
    let disposed=false;
    let updated=false;
    const setMotion=(value:boolean)=>{reduced.current=value;setPinReduced(value);};
    void AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(!disposed&&!updated)setMotion(value);}).catch(()=>{});
    const listener=AccessibilityInfo.addEventListener('reduceMotionChanged',value=>{updated=true;setMotion(value);});
    return()=>{disposed=true;mounted.current=false;nativeReady.current=false;revision.current++;listener.remove();};
  },[ios]);
  const catalogue=props.events;
  const slots=useMemo(()=>createMapDisplaySlots(),[props.slotContext]);
  const sites=useMemo(()=>mapSites(catalogue,slots),[catalogue,slots]);
  const visibleSites=useMemo(()=>indexMapSites(sites),[sites]);
  const [markers,setMarkers]=useState<NativeMarker[]>([]);
  const [ghosts,setGhosts]=useState<NativeMarker[]>([]);
  const motion=useMemo(()=>createMarkerMotion<NativeMarker>(),[]);
  const bindings=useRef(new Map<string,ReturnType<typeof bindFrame>>());
  const presentation=useRef({active:[] as NativeMarker[],ghosts:[] as NativeMarker[]});
  const inMotion=useRef(false);
  const motionFrame=useRef<number|undefined>(undefined),gesturing=useRef(false);
  const drawMotion=useRef<()=>void>(()=>{});
  const membership=useRef(new Map<string,string>());
  const drawn=useRef<{scope?:string;slotContext?:string;sites:NativeSite[];groups:Map<string,DiscoveryMarker<NativeEvent>>;visibleLive:Set<string>;sample:Awaited<ReturnType<typeof sampleCamera>>;projectMarker:(marker:NativeMarker)=>Pixel|undefined;zoom:number}|undefined>(undefined);
  const projectionEpoch=useRef(0),lastZoomDirection=useRef(0);
  const cameraState=useRef({center:props.center,zoom:props.zoom,bounds:undefined as PinViewport|undefined});
  // Only the SDK may update the observed viewport. Gesture samples must
  // never turn into new camera commands or rebuild unchanged venue meshes.
  const [coverage,setCoverage]=useState(cameraState.current);
  const [mix,setMix]=useState(()=>buildingMix(cameraState.current.zoom));
  const clubs=useMemo(()=>{
    const area=paddedViewport(coverage.bounds);
    const rows=coverage.zoom>=16.35 ? visibleSites(area).flatMap(site=>site.events) : [];
    return compileVenues(rows,props.now??Date.now(),coverage.center,props.selected);
  },[coverage,visibleSites,props.now,props.selected]);
  const [rendered,setRendered]=useState<Set<string>>(()=>new Set());
  const pinAlpha=(marker:NativeMarker)=>{
    if(!marker.events.length||!marker.events.every(event=>{
      const id=confirmedVenueId(event);
      return id&&rendered.has(id)&&clubs.ids.has(id);
    }))return 1;
    return 1-mix;
  };
  drawMotion.current=()=>{
    if(!nativeReady.current || !mounted.current)return;
    const state=motion.sample(cameraState.current.zoom,performance.now(),gesturing.current);
    inMotion.current=state.moving;
    const active:NativeMarker[]=[],currentGhosts:NativeMarker[]=[],present=new Set<string>();
    const current=drawn.current;
    const projectFrame=(frame:Frame)=>current?.sample?.at(frame) ?? current?.projectMarker(frame.marker);
    for(const frame of state.frames){
      const key=frame.marker.key;
      present.add(key);
      const entry=bindings.current.get(key) ?? bindFrame(frame),before=entry.frame;
      entry.frame=frame;bindings.current.set(key,entry);
      if(before.opacity!==frame.opacity)entry.opacity.setValue(frame.opacity);
      if(frame.active){
        active.push(frame.marker);
        if(before.latitude!==frame.latitude || before.longitude!==frame.longitude || before.offsetY!==frame.offsetY){
          entry.ref?.getAnimatableRef()?.setNativeProps({lngLat:[frame.longitude,frame.latitude],offset:{x:0,y:frame.offsetY}});
        }
      } else {
        // Android consumes touches on every mounted native Marker, even without
        // a listener. Draw retiring nodes outside the SDK's annotation registry.
        const point=projectFrame(frame);
        if(point){
          entry.x.setValue(point.x-MAP_MARKER_HIT_SIZE/2);entry.y.setValue(point.y+frame.offsetY-MAP_MARKER_HIT_SIZE/2);
          currentGhosts.push(frame.marker);
        }
      }
    }
    for(const key of bindings.current.keys())if(!present.has(key))bindings.current.delete(key);
    const changed=(a:NativeMarker[],b:NativeMarker[])=>a.length!==b.length || a.some((m,i)=>m!==b[i]);
    if(changed(active,presentation.current.active))setMarkers(active);
    if(changed(currentGhosts,presentation.current.ghosts))setGhosts(currentGhosts);
    presentation.current={active,ghosts:currentGhosts};
    if(state.moving && motionFrame.current===undefined){
      motionFrame.current=requestAnimationFrame(()=>{motionFrame.current=undefined;drawMotion.current();});
    }
  };
  useEffect(()=>{
    if(!ready)return;
    if(pinReduced && drawn.current){
      motion.retarget([...drawn.current.groups.values()],cameraState.current.zoom,performance.now(),{reduced:true});
      drawMotion.current();
    }
    return ()=>{if(motionFrame.current!==undefined){cancelAnimationFrame(motionFrame.current);motionFrame.current=undefined;}};
  },[pinReduced,ready,motion]);
  const refreshLayout=useRef<()=>void>(()=>{});
  useEffect(()=>{
    if(!ready)return;
    const view=map.current;
    if(!view)return;
    let active=true, busy=false, dirty=false, frame:number|undefined;
    const current=()=>active && nativeReady.current && mounted.current && view===map.current && attempt===activeAttempt.current;
    const schedule=()=>{
      if(!current())return;
      dirty=true;
      if(busy || frame!==undefined)return;
      frame=requestAnimationFrame(async()=>{
        frame=undefined;
        if(!current())return;
        dirty=false;busy=true;
        const {center,zoom,bounds}=cameraState.current, area=paddedViewport(bounds);
        const visible=visibleSites(area);
        const version=revision.current,epoch=projectionEpoch.current,intent=cameraIntent.current;
        try{
          const {pixel,sample}=await projectSites(view,visible,center,zoom);
          if(!current())return;
          // Keep coalesced samples on a monotone pinch. A reversal or new
          // interaction invalidates its previous cut even if the bridge answers late.
          if(epoch!==projectionEpoch.current || intent!==cameraIntent.current){dirty=true;return;}
          const old=drawn.current;
          const previous=old?.scope===props.scope ? membership.current : new Map<string,string>();
          const result=layoutMarkers(visible,pixel,zoom,previous,event=>isLive(event,props.now),fontScale);
          const visibleLive=new Set(result.markers.filter(marker=>marker.liveCount>0 && pinIsInViewport(marker.latitude,marker.longitude,bounds)).map(marker=>marker.key));
          const changed=old?.sites!==sites || old.scope!==props.scope || result.markers.length!==old.groups.size || result.membership.size!==previous.size ||
            visibleLive.size!==old.visibleLive.size || [...visibleLive].some(key=>!old.visibleLive.has(key)) ||
            visible.some(site=>previous.get(site.key)!==result.membership.get(site.key)) ||
            result.markers.some(marker=>{
              const prior=old.groups.get(marker.key);
              return !prior || prior.liveCount!==marker.liveCount || prior.latitude!==marker.latitude || prior.longitude!==marker.longitude;
            });
          membership.current=result.membership;
          const projectMarker=(marker:NativeMarker)=>sample?.at(marker) ?? pixel(marker.sites[0]!);
          drawn.current={scope:props.scope,slotContext:props.slotContext,sites,sample,zoom,projectMarker,visibleLive,groups:new Map(result.markers.map(marker=>[marker.key,marker]))};
          // The SDK tracks the geographic positions itself during pinch and pan.
          // React updates annotation views only for a changed presentation.
          if(changed){
            motion.retarget(result.markers,zoom,performance.now(),{reduced:reduced.current,reset:!old || old.slotContext!==props.slotContext,dataChanged:old?.sites!==sites || old?.scope!==props.scope,cameraMoving:gesturing.current});
          }
          if(changed || (motionFrame.current===undefined && inMotion.current))drawMotion.current();
          if(version===revision.current){
            const selectedId=latest.current.selected;
            const selectedGroup=selectedId && result.markers.find(marker=>marker.events.some(row=>row.id===selectedId));
            const point=selectedGroup?projectMarker(selectedGroup):undefined;
            latest.current.onSelectedPoint(point && selectedGroup && Number.isFinite(point.x) && Number.isFinite(point.y)?
              point:null);
          }
        }catch{
          if(current() && version===revision.current)latest.current.onSelectedPoint(null);
        }finally{
          busy=false;
          if(current() && dirty)schedule();
        }
      });
    };
    refreshLayout.current=schedule;schedule();
    return ()=>{
      active=false;refreshLayout.current=()=>{};
      if(frame!==undefined)cancelAnimationFrame(frame);
    };
  },[sites,visibleSites,ready,props.now,props.scope,props.slotContext,attempt,fontScale,motion]);
  const activeSites=useMemo(()=>new Map(sites.map(site=>[site.key,site])),[sites]);
  const liveGroups=useMemo(()=>{
    if(drawn.current?.sites===sites)return markers;
    // Keep eligible annotations mounted through a metadata refresh. Removed
    // events disappear immediately, even when the new projection is in flight.
    return markers.filter(marker=>marker.events.every(event=>
      activeSites.get(confirmedVenueId(event)?'venue:'+event.venueId:'event:'+event.id)?.events.some(row=>row.id===event.id)));
  },[markers,sites,activeSites]);
  const selectedGroup=liveGroups.find(marker=>marker.events.some(event=>event.id===props.selected));
  const fallback=props.events.find(event=>event.id===props.selected);
  const selected=selectedGroup ?? (validCoordinate(fallback as Coordinate)?fallback as NativeEvent & Coordinate:undefined);
  const selectedRef=useRef(selected);selectedRef.current=selected;
  const updatePoint=async()=>{
    if(!mounted.current||attempt!==activeAttempt.current)return;
    const version=++revision.current,coordinate=selectedRef.current;
    const view=map.current;
    if(!nativeReady.current||!view||!coordinate){latest.current.onSelectedPoint(null);return;}
    const current=()=>mounted.current&&nativeReady.current&&version===revision.current&&attempt===activeAttempt.current&&view===map.current;
    // MapLibre resolves its native handle before returning a Promise. A missing
    // handle throws synchronously, so a chained .catch() cannot protect render.
    try {
      const frame='key' in coordinate ? bindings.current.get(coordinate.key)?.frame : undefined;
      const point=await view.project([frame?.longitude??coordinate.longitude,frame?.latitude??coordinate.latitude]);
      if(current())latest.current.onSelectedPoint(Number.isFinite(point[0])&&Number.isFinite(point[1])?
        {x:point[0],y:point[1]}:null);
    } catch {
      if(current())latest.current.onSelectedPoint(null);
    }
  };
  useEffect(()=>{void updatePoint();},[props.selected,selected?.latitude,selected?.longitude,ready,attempt]);
  useEffect(()=>{
    cameraIntent.current++;
    if(ready)camera.current?.easeTo({center:[props.center.longitude,props.center.latitude],zoom:props.zoom,duration:reduced.current?0:250});
  },[ready,props.center.latitude,props.center.longitude,props.zoom]);
  const lastLocalFocus=useRef<{id:string;point:string}|null>(null);
  useEffect(()=>{
    const request=props.focus, view=map.current, control=camera.current;
    if(!ready||!view||!control||!request||request.id!==props.selected)return;
    const event=props.events.find(event=>event.id===request.id);
    if(!event||!validCoordinate(event as Coordinate))return;
    const previous=lastLocalFocus.current;
    lastLocalFocus.current={id:event.id,point:mapPointKey(event)};
    if(request.visibleOnly && previous && previous.id!==event.id && previous.point===mapPointKey(event))return;
    const displayed=drawn.current?.groups.get('event:'+event.id);
    const zoom=Math.max(18,cameraState.current.zoom), height=size.current.height||844, duration=reduced.current?0:550;
    const center:[number,number]=[event.longitude!,event.latitude!];
    const padding={top:Math.min(80,height*.12),right:36,bottom:Math.max(0,Math.min((props.attributionBottom??0)+24,height-80)),left:36};

    const intent=++cameraIntent.current;
    const current=()=>mounted.current&&nativeReady.current&&intent===cameraIntent.current&&attempt===activeAttempt.current&&view===map.current
      &&latest.current.focus?.revision===request.revision&&latest.current.selected===request.id;
    if(request.visibleOnly){
      // A local swipe usually shares the same pin. Keep the current zoom,
      // pitch and bearing; translate only the excess outside the usable area.
      void (async()=>{
        try{
          const destination:[number,number]=displayed ? [displayed.longitude,displayed.latitude] : center;
          const [anchorX,anchorY]=await view.project(destination);
          const x=anchorX,y=anchorY;
          const {width,height}=size.current;
          if(!current()||!width||!height||!Number.isFinite(x)||!Number.isFinite(y))return;
          const left=34,right=Math.max(left,width-34),top=Math.min(100,height*.2),bottom=Math.max(top,height-(props.layoutBottom??props.attributionBottom??0)-30);
          const dx=x-Math.max(left,Math.min(right,x)), dy=y-Math.max(top,Math.min(bottom,y));
          if(dx===0&&dy===0)return;
          // Preserve the projection and padding. Move by the ground delta
          // between the desired pixel and the event, even with camera pitch.
          const under=await view.unproject([anchorX-dx,anchorY-dy]);
          if(!current()||!under.every(Number.isFinite))return;
          const ground=project({latitude:under[1],longitude:under[0]},0);
          const eventGround=project({latitude:destination[1],longitude:destination[0]},0);
          const origin=project(cameraState.current.center,0), east=eventGround.x-ground.x;
          const next=unproject({x:origin.x+east-256*Math.round(east/256),y:origin.y+eventGround.y-ground.y},0);
          control.easeTo({center:[((next.longitude+540)%360)-180,next.latitude],duration:reduced.current?0:280});
        }catch{ /* Ignore a detached map or an interrupted focus. */ }
      })();
      return ()=>{cameraIntent.current++;};
    }
    if(Platform.OS!=='ios'){control.flyTo({center,zoom,pitch:50,padding,duration});return;}
    // Verify the visible pin, not the requested camera settings. On a missed
    // flight, try one direct movement. On replacement or manual pan, do nothing.
    const verifyPin=async()=>{
      if(!current())return;
      try{
        const coordinate=selectedRef.current;
        const [x,y]=await view.project(coordinate?[coordinate.longitude,coordinate.latitude]:center);
        const {width,height}=size.current;
        const safeBottom=height-(latest.current.attributionBottom??0);
        if(!current()||!width||safeBottom<=padding.top+48)return;
        if(x>=24&&x<=width-24&&y>=padding.top+24&&y<=safeBottom-24)return;
        await control.setStop({center,zoom,pitch:45,padding:{top:1,bottom:1,left:0,right:0},
          duration:reduced.current?0:240,easing:'ease'});
      }catch{ /* The native view can be detached while the command is in flight. */ }
    };
    try {
      void control.setStop({center,zoom,pitch:50,padding,duration,easing:'fly'}).catch(()=>{});
    } catch { return; }
    const timer=setTimeout(()=>void verifyPin(),duration+80);
    return()=>{cameraIntent.current++;clearTimeout(timer);};
  },[ready,attempt,props.focus?.id,props.focus?.revision,props.selected]);
  const trackCamera=(view:ViewState)=>{
    if(!mounted.current||!nativeReady.current||attempt!==activeAttempt.current)return;
    const delta=view.zoom-cameraState.current.zoom;
    if(Math.abs(delta)>.00001){
      const direction=Math.sign(delta);
      if(lastZoomDirection.current && direction!==lastZoomDirection.current)projectionEpoch.current++;
      lastZoomDirection.current=direction;
    }
    cameraState.current={center:{longitude:view.center[0],latitude:view.center[1]},zoom:view.zoom,bounds:view.bounds};
    setMix(buildingMix(view.zoom));
    const observed=cameraState.current;
    setCoverage(previous=>{
      if ((previous.zoom>=16.35)!==(view.zoom>=16.35))return observed;
      if(view.zoom<16.35)return previous;
      const bounds=previous.bounds;
      if(!bounds || !gesturing.current || Math.abs(previous.zoom-view.zoom)>.25)return observed;
      const [west,south,east,north]=bounds;
      return Math.abs(observed.center.longitude-previous.center.longitude)>Math.abs(east-west)*.12 ||
        Math.abs(observed.center.latitude-previous.center.latitude)>Math.abs(north-south)*.12 ? observed : previous;
    });
    refreshLayout.current();
  };
  function hitTargets(point:readonly number[]): NativeMarker[] {
    const current=drawn.current;
    if(!current || point.length!==2 || !point.every(Number.isFinite))return [];
    const owners:NativeMarker[]=[];
    for(const entry of bindings.current.values())if(entry.frame.active&&pinAlpha(entry.frame.marker)>0)owners.push(entry.frame.marker);
    const hits=mapHitEvents(owners,marker=>{
      const frame=bindings.current.get(marker.key)?.frame;
      if(!frame)return;
      const pixel=current.sample?.at(frame) ?? current.projectMarker(marker);
      return pixel;
    },{x:point[0]!,y:point[1]!},event=>isLive(event,latest.current.now),fontScale);
    const ids=new Set(hits.map(event=>event.id));
    return owners.filter(marker=>marker.events.some(row=>ids.has(row.id)));
  }
  function press(point?:readonly number[],fallbackMarker?:NativeMarker) {
    const current=drawn.current, touch=nativeTouch.current;
    nativeTouch.current=null;
    if(!current || current.sites!==sites || current.scope!==latest.current.scope || !nativeReady.current ||
       attempt!==activeAttempt.current || latest.current.events!==catalogue)return;
    const captured=touch && (touch.releasedAt===undefined || performance.now()-touch.releasedAt<650);
    if(captured && (touch.cancelled || touch.scope!==latest.current.scope || touch.events!==catalogue))return;
    const owners=captured ? touch.targets : point ? hitTargets(point) : [];
    if (!owners.length && !captured && fallbackMarker) {
      const currentFrame=bindings.current.get(fallbackMarker.key)?.frame;
      if (!currentFrame?.active) return;
      owners.push(currentFrame.marker);
    }
    cameraIntent.current++;
    if(owners.length>1){
      const events=owners.flatMap(marker=>marker.events);
      const preferred=frontMapEvent(events,latest.current.selected,undefined,event=>isLive(event,latest.current.now));
      latest.current.onGroup(events.map(event=>event.id),preferred?.id);
      return;
    }
    const target=owners[0];
    if(!target){
      const intent=cameraIntent.current,instance=map.current;
      if(!point||!instance||!clubs.ids.size||current.zoom<=16.5){latest.current.onSelect(null);return}
      const valid=()=>mounted.current&&nativeReady.current&&map.current===instance&&latest.current.events===catalogue&&cameraIntent.current===intent;
      void instance.queryRenderedFeatures([point[0]!,point[1]!],{layers:['spottr-club-surfaces','spottr-club-glass']}).then(features=>{
        if(!valid())return;
        const surfaces=features.filter(f=>clubs.ids.has(f.properties?.venue));
        const specific=surfaces.filter(f=>!['host','roof'].includes(f.properties?.part));
        const venues=new Set((specific.length?specific:surfaces).map(f=>f.properties?.venue));
        if(!specific.length)for(const model of clubs.models){
          if(model.hostKey && clubs.models.some(other=>venues.has(other.id)&&other.hostKey===model.hostKey))
            venues.add(model.id);
        }
        const hits=sites.flatMap(site=>site.events).filter(row=>venues.has(confirmedVenueId(row)));
        if(hits.length>1)latest.current.onGroup(hits.map(row=>row.id),frontMapEvent(hits,latest.current.selected,undefined,event=>isLive(event,latest.current.now))?.id);
        else latest.current.onSelect(hits[0]?.id??null);
      }).catch(()=>{if(valid())latest.current.onSelect(null)});
      return;
    }
    if(target.events.length===1){
      const id=target.events[0]!.id,localEvents=target.sites[0]!.localEvents;
      if(localEvents.length>1)latest.current.onGroup(localEvents.map(row=>row.id),id);
      else latest.current.onSelect(id);
      return;
    }
    if(target.expansion!==null){
      const top=Math.min(80,size.current.height*.15),bottom=Math.min(props.layoutBottom??props.attributionBottom??0,size.current.height*.6);
      const zoom=expansionZoom(current.sample,target,current.zoom,size.current,top,bottom,fontScale,props.obstacles,latest.current.now);
      if(zoom!==undefined){
        camera.current?.flyTo({center:[target.longitude,target.latitude],zoom,padding:{top,bottom,left:0,right:0},duration:reduced.current?0:450});
        return;
      }
    }
    const preferred=frontMapEvent(target.events,latest.current.selected,undefined,event=>isLive(event,latest.current.now));
    latest.current.onGroup(target.events.map(row=>row.id),preferred?.id);
  }
  function artwork(marker:NativeMarker,active:boolean){
    const cluster=marker.events.length>1, event=marker.events[0]!;
    const chosen=active && marker.events.some(e=>e.id===props.selected);
    return cluster ? <MapCluster count={marker.events.length} liveCount={marker.liveCount} selected={chosen}/> :
      <IosEventPin selected={chosen} live={isLive(event,props.now)}
        reducedMotion={pinReduced} visible={active && pinVisible && (!isLive(event,props.now)||!!drawn.current?.visibleLive.has(marker.key))}/>;
  }
  return <View style={StyleSheet.absoluteFill} pointerEvents="box-none" ref={surface}
    onLayout={()=>surface.current?.measureInWindow((x,y)=>{surfaceOrigin.current={x,y};})}
    onTouchStartCapture={event=>{
      const touch=event.nativeEvent,origin=surfaceOrigin.current;
      const point:[number,number]=[touch.pageX-origin.x,touch.pageY-origin.y];
      nativeTouch.current={point,cancelled:touch.touches.length!==1,scope:props.scope,events:catalogue,targets:hitTargets(point)};
    }} onTouchMoveCapture={event=>{
      const touch=nativeTouch.current,origin=surfaceOrigin.current;
      if(touch && (event.nativeEvent.touches.length!==1 ||
        Math.hypot(event.nativeEvent.pageX-origin.x-touch.point[0],event.nativeEvent.pageY-origin.y-touch.point[1])>8))touch.cancelled=true;
    }} onTouchEndCapture={()=>{if(nativeTouch.current)nativeTouch.current.releasedAt=performance.now();}}
    onTouchCancelCapture={()=>{if(nativeTouch.current){nativeTouch.current.cancelled=true;nativeTouch.current.releasedAt=performance.now();}}}>
    <MapView key={attempt} ref={map} testID="event-map" style={StyleSheet.absoluteFill}
      mapStyle={darkStyle as unknown as StyleSpecification} attribution={true} attributionPosition={{left:4,bottom:props.attributionBottom??112}} logo={false}
      onLayout={event=>{size.current=event.nativeEvent.layout;refreshLayout.current();}}
      onPress={event=>press(event.nativeEvent.point)}
      onDidFinishLoadingStyle={()=>{if(mounted.current&&attempt===activeAttempt.current)setRendered(new Set());}}
      onDidFinishRenderingFrameFully={rendered===clubs.ids?undefined:()=>{
        if(mounted.current&&nativeReady.current&&attempt===activeAttempt.current)setRendered(clubs.ids);
      }}
      onDidFinishLoadingMap={()=>{if(!mounted.current||attempt!==activeAttempt.current)return;nativeReady.current=true;setReady(true);setFailed(false);void updatePoint();}}
      onDidFailLoadingMap={()=>{if(!mounted.current||attempt!==activeAttempt.current)return;nativeReady.current=false;revision.current++;setReady(false);setFailed(true);latest.current.onSelectedPoint(null);}}
      onRegionWillChange={event=>{if(event.nativeEvent.userInteraction&&attempt===activeAttempt.current){cameraIntent.current++;if(nativeTouch.current)nativeTouch.current.cancelled=true;}}}
      onRegionIsChanging={event=>{gesturing.current=true;trackCamera(event.nativeEvent);}}
      onRegionDidChange={event=>{if(!mounted.current||attempt!==activeAttempt.current)return;const view=event.nativeEvent;gesturing.current=false;trackCamera(view);props.onViewport({latitude:view.center[1],longitude:view.center[0]},view.zoom);}}>
      <Camera ref={camera} initialViewState={{center:[props.center.longitude,props.center.latitude],zoom:props.zoom,pitch:45}} minZoom={3} maxZoom={20}/>
      {ready&&clubs.ids.size>0&&<GeoJSONSource id="spottr-clubs" data={clubs.data}>
        <Layer id="spottr-club-surfaces" type="fill-extrusion" minzoom={16.5} filter={['!=',['get','part'],'pane']} paint={{'fill-extrusion-color':['get','color'],'fill-extrusion-height':['get','top'],'fill-extrusion-base':['get','base'],'fill-extrusion-opacity':['interpolate',['linear'],['zoom'],16.5,0,16.825,.15625,17.15,.5,17.475,.84375,17.8,1]}}/>
        <Layer id="spottr-club-glass" type="fill-extrusion" minzoom={16.5} filter={['==',['get','part'],'pane']} paint={{'fill-extrusion-color':['get','color'],'fill-extrusion-height':['get','top'],'fill-extrusion-base':['get','base'],'fill-extrusion-opacity':['interpolate',['linear'],['zoom'],16.5,0,17.8,.34]}}/>
      </GeoJSONSource>}
      {validCoordinate(props.location)&&<Marker id="user-location" lngLat={[props.location.longitude,props.location.latitude]}><View style={s.location}/></Marker>}
      {liveGroups.map(marker=>{
        const entry=bindings.current.get(marker.key);
        const alpha=pinAlpha(marker);
        if(!entry || alpha===0)return null;
        const {frame}=entry,cluster=marker.events.length>1,event=marker.events[0]!;
        const count=marker.events.length,liveCount=marker.liveCount,chosen=marker.events.some(row=>row.id===props.selected);
        const title=event.title+(isLive(event,props.now)?', '+copy('common.liveNow'):'');
        const label=cluster?copy(liveCount?'eventMap.clusterLive':'eventMap.cluster',{count,liveCount})+'. '+
          copy(marker.expansion===null?'eventMap.openVenue':'eventMap.exploreGroup'):title;
        return <Marker key={marker.key} id={marker.key} ref={ref=>{entry.ref=ref;}}
          lngLat={[frame.longitude,frame.latitude]} selected={chosen} offset={[0,frame.offsetY]} style={s.iosAnnotation}
          accessible accessibilityRole="button" accessibilityState={{selected:chosen}} accessibilityLabel={label}
          onPress={click=>{
            click.stopPropagation();
            // iOS reports the annotation coordinate here. Keep the actual touch
            // from the map wrapper. Accessibility activation has no touch.
            press(ios ? undefined : click.nativeEvent?.point,marker);
          }}>
          <Animated.View pointerEvents="none" style={[s.artFrame,{opacity:entry.opacity}]}
            accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>{alpha<1?<View style={{opacity:alpha}}>{artwork(marker,true)}</View>:artwork(marker,true)}</Animated.View>
        </Marker>;
      })}
    </MapView>
    {ready && ghosts.length>0 && drawn.current?.sites===sites && <View pointerEvents="none" style={StyleSheet.absoluteFill}
      accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {ghosts.map(marker=>{
        const entry=bindings.current.get(marker.key);
        return entry && !entry.frame.active && <Animated.View key={marker.key} testID="map-retiring-marker" pointerEvents="none"
          style={[s.ghost,{opacity:entry.opacity,transform:[{translateX:entry.x},{translateY:entry.y}]}]}>{artwork(marker,false)}</Animated.View>;
      })}
    </View>}
    {failed&&!props.onErrorChange&&<View style={s.failure}><Feedback compact title={copy('eventMap.loadFailed')} retry={()=>{nativeReady.current=false;revision.current++;setReady(false);setFailed(false);setAttempt(++activeAttempt.current);latest.current.onSelectedPoint(null);}}/></View>}
  </View>;
}
const s=StyleSheet.create({
  iosAnnotation:{overflow:'visible'},
  ghost:{position:'absolute',left:0,top:0,width:MAP_MARKER_HIT_SIZE,height:MAP_MARKER_HIT_SIZE,overflow:'visible'},
  artFrame:{width:MAP_MARKER_HIT_SIZE,height:MAP_MARKER_HIT_SIZE,overflow:'visible'},
  location:{width:14,height:14,borderRadius:7,borderWidth:2,borderColor:'white',backgroundColor:colors.accent},
  failure:{position:'absolute',top:90,left:16,right:76,maxWidth:420},
});
