"use client";
import {useEffect,useRef,type PointerEvent,type ReactNode} from 'react';
import s from './groups.module.css';

export function GroupPin({children,onChoose}:{children:ReactNode;onChoose:()=>void}) {
 const ref=useRef<HTMLButtonElement>(null);
 const contact=useRef<{id:number;x:number;y:number}|null>(null);
 const cancelled=useRef(false);
 const last=useRef(-Infinity);
 function release(cancel=false) {
  contact.current=null;
  if(cancel)cancelled.current=true;
  ref.current?.removeAttribute('data-contact');
 }
 useEffect(()=>{
  const cancel=()=>release(true);
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',cancel);
  return ()=>{window.removeEventListener('blur',cancel);document.removeEventListener('visibilitychange',cancel)};
 },[]);
 const move=(e:PointerEvent<HTMLButtonElement>)=>{
  const origin=contact.current;
  if(!origin||origin.id!==e.pointerId)return;
  if(Math.hypot(e.clientX-origin.x,e.clientY-origin.y)>14){release(true);return}
  const el=e.currentTarget,rect=el.getBoundingClientRect();
  el.style.setProperty('--pin-dx',((e.clientX-origin.x)*.28)+'px');
  el.style.setProperty('--pin-dy',((e.clientY-origin.y)*.28)+'px');
  el.style.setProperty('--pin-x',(e.clientX-rect.x)+'px');
  el.style.setProperty('--pin-y',(e.clientY-rect.y)+'px');
 };
 return <button type="button" ref={ref} data-testid="group-summary" className={s.summary}
  onPointerDown={e=>{
   if(!e.isPrimary||e.button!==0)return;
   cancelled.current=false;
   contact.current={id:e.pointerId,x:e.clientX,y:e.clientY};
   e.currentTarget.setPointerCapture(e.pointerId);
   move(e);e.currentTarget.dataset.contact='true';
  }}
  onPointerMove={move} onPointerCancel={()=>release(true)} onBlur={()=>release(true)}
  onLostPointerCapture={()=>{if(contact.current)release(true)}}
  onPointerUp={e=>{move(e);release()}} onContextMenu={e=>e.preventDefault()}
  onClick={e=>{
   if((e.detail!==0&&cancelled.current)||performance.now()-last.current<400)return;
   last.current=performance.now();onChoose();
  }}>{children}</button>;
}
