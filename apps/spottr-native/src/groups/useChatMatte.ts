import {useEffect,useState} from 'react';
import {Platform} from 'react-native';
import {useReducedTransparencyPreference} from '../ui/useReducedTransparencyPreference';

export function useChatMatte() {
  const ios=useReducedTransparencyPreference();
  const [web,setWeb]=useState(false);
  useEffect(()=>{
    if(Platform.OS!=='web'||typeof window==='undefined'||!window.matchMedia)return;
    const media=window.matchMedia('(prefers-reduced-transparency: reduce)');
    const update=()=>setWeb(media.matches);
    update();
    media.addEventListener?.('change',update);
    return ()=>media.removeEventListener?.('change',update);
  },[]);
  return Platform.OS==='ios'?ios:web;
}
