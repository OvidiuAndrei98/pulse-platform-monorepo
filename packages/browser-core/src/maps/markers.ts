import { iosEventPinGlow, iosEventPinOutline, iosEventPinShape, iosEventPinStyles } from './eventPin';

export function installMapMarkerStyles() {
  if(document.getElementById('spottr-event-marker-styles'))return;
  const style=document.createElement('style');style.id='spottr-event-marker-styles';style.textContent=iosEventPinStyles;document.head.append(style);
}

/** Stable DOM nodes: selection/count updates do not restart the live timeline. */
export function updateMapMarker(button: HTMLButtonElement, options: {count?:number;liveCount:number;selected:boolean;label:string}) {
  const {count,liveCount,selected,label}=options,live=liveCount>0;
  button.classList.add(count?'spottr-map-cluster':'spottr-map-pin',...(count?[]:['spottr-ios-pin']));
  button.dataset.live=String(live);button.dataset.selected=String(selected);
  button.dataset.totalCount=String(count??1);button.dataset.liveCount=String(liveCount);
  button.setAttribute('aria-label',label);button.setAttribute('aria-pressed',String(selected));button.title=label;
  if(count){
    if(!button.firstElementChild){
      for(const name of ['back','aura','body']){const part=document.createElement('span');part.className='spottr-map-cluster-'+name;part.setAttribute('aria-hidden','true');button.append(part);}
      const value=document.createElement('span');value.className='spottr-map-cluster-count';button.querySelector('.spottr-map-cluster-body')!.append(value);
    }
    button.querySelector('.spottr-map-cluster-count')!.textContent=String(count);
  }else{
    let artwork=button.querySelector('.spottr-ios-pin-artwork');
    if(!artwork){artwork=document.createElement('span');artwork.className='spottr-ios-pin-artwork';artwork.append(iosEventPinShape());button.append(artwork);}
    const aura=artwork.querySelector('.spottr-ios-pin-aura');
    if(live&&!aura){
      const idle=iosEventPinShape(true);idle.classList.replace('spottr-ios-pin-aura','spottr-ios-pin-idle');
      artwork.prepend(idle,iosEventPinShape(true));artwork.append(iosEventPinGlow());
    }
    if(!live&&aura){aura.remove();artwork.querySelector('.spottr-ios-pin-idle')?.remove();artwork.querySelector('.spottr-ios-pin-glow')?.remove();}
    const outline=artwork.querySelector('.spottr-ios-pin-outline');
    if(selected&&!outline)artwork.append(iosEventPinOutline());
    if(!selected)outline?.remove();
  }
  let badge=button.querySelector('.spottr-map-live-badge');
  if(live){
    if(!badge){badge=document.createElement('span');badge.className='spottr-map-live-badge';badge.setAttribute('aria-hidden','true');button.append(badge);}
    badge.textContent=count?`${liveCount} LIVE`:'LIVE';
  }else badge?.remove();
}

export function observeMapMarkerMotion(host:HTMLElement, active=()=>true) {
  const observer=typeof IntersectionObserver==='undefined'?undefined:new IntersectionObserver(entries=>{
    for(const entry of entries)(entry.target as HTMLElement).dataset.pinInView=String(entry.isIntersecting);
  },{root:host});
  const update=()=>{host.dataset.pinMotion=String(!document.hidden&&active());};
  document.addEventListener('visibilitychange',update);update();
  return {
    observe(node:HTMLElement){node.dataset.pinInView='true';observer?.observe(node);},
    unobserve(node:HTMLElement){observer?.unobserve(node);},
    dispose(){observer?.disconnect();document.removeEventListener('visibilitychange',update);},
  };
}
