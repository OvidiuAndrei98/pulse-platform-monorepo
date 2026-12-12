import { useEffect, useRef, useState } from "react";
import { mountVectorMap, type VectorMapController, type VectorEventMapProps as SharedVectorEventMapProps } from "@packages/browser-core/maps/vectorMap";
import { loadMapStyles } from "./mapStyles.web";
export type { MapEvent, MapFocus } from "@packages/browser-core/maps/vectorMap";
export type VectorEventMapProps = SharedVectorEventMapProps & { onErrorChange?: (failed: boolean) => void };

export function VectorEventMap(props: VectorEventMapProps) {
  const host=useRef<HTMLDivElement>(null), latest=useRef(props), instance=useRef<VectorMapController|undefined>(undefined);
  latest.current=props;
  const [attempt,setAttempt]=useState(0),[failed,setFailed]=useState(false);
  useEffect(()=>{props.onErrorChange?.(failed);},[failed,props.onErrorChange]);
  useEffect(()=>{
    let active=true,scene:VectorMapController|undefined;
    setFailed(false);
    void loadMapStyles().then(()=>{
      if(!active)return;
      scene=mountVectorMap(host.current!,()=>latest.current,setFailed);instance.current=scene;
      scene?.attribution(latest.current.attributionBottom??0);
    }).catch(()=>{if(active)setFailed(true);});
    return()=>{active=false;scene?.dispose();if(instance.current===scene)instance.current=undefined;};
  },[attempt]);
  useEffect(()=>{instance.current?.viewport(props.center,props.zoom);},[props.center.latitude,props.center.longitude,props.zoom]);
  useEffect(()=>{instance.current?.render();},[props.events,props.scope,props.slotContext,props.selected,props.location,props.now,props.layoutBottom,props.obstacles,props.attributionBottom]);
  useEffect(()=>{instance.current?.focus();},[props.focus?.id,props.focus?.revision]);
  useEffect(()=>{instance.current?.attribution(props.attributionBottom??0);},[props.attributionBottom,attempt]);
  return <>
    <div ref={host} data-testid="event-map" role="region" aria-label={props.label} className="spottr-vector-map"/>
    {failed&&!props.onErrorChange&&<div role="status" className="spottr-map-error"><span>{props.errorLabel}</span><button type="button" onClick={()=>setAttempt(value=>value+1)}>{props.retryLabel}</button></div>}
  </>;
}
