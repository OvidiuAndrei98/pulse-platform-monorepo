"use client";

import {useCallback,useEffect,useRef,useState} from 'react';
import {ApiClient,ApiError,type ReadableSchema} from '@packages/api-client/client';
import {chooseWalletTicket,rememberWalletTicket,type EventTickets,type TicketViewerMode} from '@packages/app-core/tickets/wallet';
import {useCachedClientQuery} from '@/lib/useCachedClientQuery';

export type UserTicket=ReadableSchema<'UserTicketResponse'>;
export type WalletGroup=EventTickets<UserTicket>;
type Presentation={owner:string; event:Pick<UserTicket,'eventId'|'eventTitle'|'startTime'>;id:string;mode:TicketViewerMode};
const empty:UserTicket[]=[];

export function useWallet(owner?:string) {
  const opening=useRef<Presentation|null>(null),[selection,setSelection]=useState<Presentation|null>(null);
  const viewer=selection?.owner===owner?selection:null;
  useEffect(()=>{
    if(opening.current&&opening.current.owner!==owner){opening.current=null;setSelection(null);}
  },[owner]);
  const [now,setNow]=useState(()=>Date.now());
  const query=useCachedClientQuery<UserTicket[]>(owner?'wallet:'+owner:null,async()=>(await ApiClient.instance.get('/users/me/tickets',{cache:"no-store"}))??empty,empty);
  useEffect(()=>{
    const update=()=>setNow(Date.now());
    const clock=window.setInterval(update,60_000);
    document.addEventListener('visibilitychange',update);
    return()=>{window.clearInterval(clock);document.removeEventListener('visibilitychange',update);};
  },[]);
  useEffect(()=>{
    if(!viewer)return;
    const refresh=()=>{if(document.visibilityState==='visible')void query.retry();};
    const timer=window.setInterval(refresh,5000);
    document.addEventListener('visibilitychange',refresh);
    return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
  },[viewer,query.retry]);
  const open=useCallback((group:WalletGroup,mode:TicketViewerMode,explicit?:UserTicket)=>{
    if(!owner||opening.current?.owner===owner)return;
    const ticket=explicit??chooseWalletTicket(owner,group,Date.now());
    if(!ticket||ticket.eventId!==group.eventId)return;
    const next={owner,event:{eventId:ticket.eventId,eventTitle:ticket.eventTitle,startTime:ticket.startTime},id:ticket.id,mode};
    opening.current=next;rememberWalletTicket(owner,group.eventId,ticket.id);setSelection(next);
  },[owner]);
  const close=useCallback(()=>{opening.current=null;setSelection(null);},[]);
  const error=query.error??query.refreshError;
  const inaccessible=error instanceof ApiError&&[401,403,404].includes(error.status);
  return {...query,now,viewer,open,close,error:inaccessible?error:query.error,tickets:inaccessible?empty:query.data};
}
