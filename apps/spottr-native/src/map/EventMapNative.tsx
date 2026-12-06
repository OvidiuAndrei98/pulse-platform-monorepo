import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import type { MapRef, CameraRef, StyleSpecification } from '@maplibre/maplibre-react-native';
import { MapPin } from 'lucide-react-native';
import darkStyle from '@packages/app-core/events/map/openFreeMapDark.json';
import { usePreferences } from '../usePreferences';
import { Text } from '../ui/Text';
import { Feedback } from '../ui/common';
import { colors } from '../ui/theme';
import { isLive } from '../data/events';
import { clusterEvents, clusterZoom, radialPositions, validCoordinate, type Coordinate } from '@packages/app-core/maps/geometry';
import type { EventMapProps } from './types';
import { IosEventPin } from './IosEventPin';
import { IOS_EVENT_PIN_OFFSET_Y, pinIsInViewport, type PinViewport } from './liveEventPin';
import { useIosMapPinVisibility } from './useIosMapPinVisibility';

const iosPinOffset: [number, number] = [0, IOS_EVENT_PIN_OFFSET_Y];

export function EventMapNative(props: EventMapProps) {
  // EventMap checks the binary before mounting this renderer. Keep the native
  // package out of module evaluation too: refreshing an unused renderer must
  // not initialize enforcing TurboModules in Expo Go.
  const { Map: MapView, Camera, Marker } = require('@maplibre/maplibre-react-native') as typeof import('@maplibre/maplibre-react-native');
  const {copy}=usePreferences();
  const map=useRef<MapRef>(null),camera=useRef<CameraRef>(null),latest=useRef(props);latest.current=props;
  const [level,setLevel]=useState(props.zoom),[ready,setReady]=useState(false),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
  const size=useRef({width:0,height:0}), cameraIntent=useRef(0);
  useEffect(()=>{props.onErrorChange?.(failed);},[failed,props.onErrorChange]);
  const reduced=useRef(false),revision=useRef(0),nativeReady=useRef(false),mounted=useRef(true),activeAttempt=useRef(0);
  const ios = Platform.OS === 'ios';
  const [pinReduced, setPinReduced] = useState(true), [pinViewport, setPinViewport] = useState<PinViewport>();
  const pinVisible = useIosMapPinVisibility() && ready;
  useEffect(()=>{
    mounted.current=true;
    let disposed=false;
    let updated=false;
    const setMotion=(value:boolean)=>{reduced.current=value;if(ios)setPinReduced(value);};
    void AccessibilityInfo.isReduceMotionEnabled().then(value=>{if(!disposed&&!updated)setMotion(value);}).catch(()=>{});
    const listener=AccessibilityInfo.addEventListener('reduceMotionChanged',value=>{updated=true;setMotion(value);});
    return()=>{disposed=true;mounted.current=false;nativeReady.current=false;revision.current++;listener.remove();};
  },[ios]);
  const clusters=useMemo(()=>clusterEvents(props.events,level+1),[props.events,level]);
  const rows=useMemo(()=>clusters.flatMap(cluster=>cluster.events.length===1?[{event:cluster.events[0]!,coordinate:cluster}]:level>17?radialPositions(cluster,level+1):[]),[clusters,level]);
  const selected=rows.find(row=>row.event.id===props.selected)?.coordinate;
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
      const point=await view.project([coordinate.longitude,coordinate.latitude]);
      if(current())latest.current.onSelectedPoint(Number.isFinite(point[0])&&Number.isFinite(point[1])?{x:point[0],y:point[1]}:null);
    } catch {
      if(current())latest.current.onSelectedPoint(null);
    }
  };
  useEffect(()=>{void updatePoint();},[props.selected,selected?.latitude,selected?.longitude,ready,attempt]);
  useEffect(()=>{
    cameraIntent.current++;
    if(ready)camera.current?.easeTo({center:[props.center.longitude,props.center.latitude],zoom:props.zoom,duration:reduced.current?0:250});
  },[ready,props.center.latitude,props.center.longitude,props.zoom]);
  useEffect(()=>{
    const request=props.focus, view=map.current, control=camera.current;
    if(!ready||!view||!control||!request||request.id!==props.selected)return;
    const event=props.events.find(event=>event.id===request.id);
    if(!event||!validCoordinate(event as Coordinate))return;
    const zoom=Math.max(18,level), height=size.current.height||844, duration=reduced.current?0:550;
    const center:[number,number]=[event.longitude!,event.latitude!];
    const padding={top:Math.min(80,height*.12),right:36,bottom:Math.max(0,Math.min((props.attributionBottom??0)+24,height-80)),left:36};
    if(Platform.OS!=='ios'){control.flyTo({center,zoom,pitch:50,padding,duration});return;}
    const intent=++cameraIntent.current;
    const current=()=>mounted.current&&nativeReady.current&&intent===cameraIntent.current&&attempt===activeAttempt.current&&view===map.current
      &&latest.current.focus?.revision===request.revision&&latest.current.selected===request.id;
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
  return <>
    <MapView key={attempt} ref={map} testID="event-map" style={StyleSheet.absoluteFill}
      mapStyle={darkStyle as unknown as StyleSpecification} attribution={true} attributionPosition={{left:4,bottom:props.attributionBottom??112}} logo={false}
      onLayout={event=>{size.current=event.nativeEvent.layout;}}
      onPress={()=>props.onSelect(null)}
      onDidFinishLoadingMap={()=>{if(!mounted.current||attempt!==activeAttempt.current)return;nativeReady.current=true;setReady(true);setFailed(false);void updatePoint();}}
      onDidFailLoadingMap={()=>{if(!mounted.current||attempt!==activeAttempt.current)return;nativeReady.current=false;revision.current++;setReady(false);setFailed(true);latest.current.onSelectedPoint(null);}}
      onRegionWillChange={event=>{if(event.nativeEvent.userInteraction&&attempt===activeAttempt.current)cameraIntent.current++;}}
      onRegionIsChanging={()=>{void updatePoint();}}
      onRegionDidChange={event=>{if(!mounted.current||attempt!==activeAttempt.current)return;const view=event.nativeEvent;setLevel(view.zoom);if(ios)setPinViewport(view.bounds);props.onViewport({latitude:view.center[1],longitude:view.center[0]},view.zoom);void updatePoint();}}>
      <Camera ref={camera} initialViewState={{center:[props.center.longitude,props.center.latitude],zoom:props.zoom,pitch:45}} minZoom={3} maxZoom={20}/>
      {validCoordinate(props.location)&&<Marker id="user-location" lngLat={[props.location.longitude,props.location.latitude]}><View style={s.location}/></Marker>}
      {level<=17&&clusters.filter(cluster=>cluster.events.length>1).map(cluster=><Marker key={'cluster:'+cluster.key} id={'cluster:'+cluster.key} lngLat={[cluster.longitude,cluster.latitude]}
        onPress={event=>{event.stopPropagation();camera.current?.flyTo({center:[cluster.longitude,cluster.latitude],zoom:clusterZoom(cluster,level),duration:reduced.current?0:450});}}>
        <View style={s.cluster} accessible accessibilityRole="button" accessibilityLabel={copy('eventMap.cluster',{count:cluster.events.length})}><Text style={{color:'white',fontWeight:'700'}}>{cluster.events.length}</Text></View>
      </Marker>)}
      {rows.map(({event,coordinate})=><Marker key={event.id} id={event.id} lngLat={[coordinate.longitude,coordinate.latitude]} selected={event.id===props.selected}
        offset={ios ? iosPinOffset : undefined} style={ios ? s.iosAnnotation : undefined}
        accessibilityRole="button" accessibilityLabel={event.title} onPress={click=>{click.stopPropagation();props.onSelect(event.id);}}>
        {ios ? <IosEventPin selected={event.id===props.selected} live={isLive(event)} reducedMotion={pinReduced}
          visible={pinVisible && pinIsInViewport(coordinate.latitude, coordinate.longitude, pinViewport)}/>
          : <View style={[s.pin,event.id===props.selected&&s.selected]}><MapPin size={22} color={event.id===props.selected?'white':colors.accent}/>{isLive(event)&&<View style={s.live}/>}</View>}
      </Marker>)}
    </MapView>
    {failed&&!props.onErrorChange&&<View style={s.failure}><Feedback compact title={copy('eventMap.loadFailed')} retry={()=>{nativeReady.current=false;revision.current++;setReady(false);setFailed(false);setAttempt(++activeAttempt.current);latest.current.onSelectedPoint(null);}}/></View>}
  </>;
}
const s=StyleSheet.create({
  iosAnnotation:{overflow:'visible'},
  pin:{width:44,height:44,borderRadius:22,borderWidth:2,borderColor:colors.accent,backgroundColor:'#19191c',alignItems:'center',justifyContent:'center',boxShadow:'0 4px 16px #0008'},
  selected:{width:48,height:48,borderRadius:24,borderWidth:3,borderColor:'white',backgroundColor:colors.accent},
  live:{position:'absolute',top:0,right:0,width:8,height:8,borderRadius:4,borderWidth:2,borderColor:'white',backgroundColor:colors.accent},
  cluster:{width:44,height:44,borderRadius:22,borderWidth:2,borderColor:colors.accent,backgroundColor:'#19191c',alignItems:'center',justifyContent:'center'},
  location:{width:14,height:14,borderRadius:7,borderWidth:2,borderColor:'white',backgroundColor:colors.accent},
  failure:{position:'absolute',top:90,left:16,right:76,maxWidth:420},
});
