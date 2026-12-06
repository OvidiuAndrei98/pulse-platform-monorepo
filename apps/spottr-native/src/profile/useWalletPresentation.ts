import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { chooseWalletTicket, rememberWalletTicket, type TicketViewerMode } from '@packages/app-core/tickets/wallet';
import type { UserTicket } from '../data/tickets';
import type { TicketGroup } from './ticketGroups';

type Presentation = { owner: string; event: Pick<UserTicket,'eventId'|'eventTitle'|'startTime'>; id: string; mode: TicketViewerMode };

export function useWalletPresentation(owner?:string) {
  const [presented,setPresented]=useState<Presentation|null>(null);
  const current=useRef<Presentation|null>(null), trigger=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    if(current.current&&current.current.owner!==owner){
      current.current=null;trigger.current=null;setPresented(null);
    }
  },[owner]);
  const open=useCallback((group:TicketGroup,mode:TicketViewerMode,explicit?:UserTicket)=>{
    if(!owner||current.current?.owner===owner)return;
    const ticket=explicit??chooseWalletTicket(owner,group,Date.now());
    if(!ticket||ticket.eventId!==group.eventId)return;
    if(Platform.OS==='web')trigger.current=document.activeElement as HTMLElement|null;
    const event={eventId:ticket.eventId,eventTitle:ticket.eventTitle,startTime:ticket.startTime};
    const next={owner,event,id:ticket.id,mode};
    current.current=next;rememberWalletTicket(owner,ticket.eventId,ticket.id);setPresented(next);
  },[owner]);
  const close=useCallback(()=>{
    current.current=null;setPresented(null);
    if(Platform.OS==='web'){
      const target=trigger.current;
      trigger.current=null;
      requestAnimationFrame(()=>{if(!current.current&&target?.isConnected)target.focus({preventScroll:true});});
    }
  },[]);
  return {presented:presented?.owner===owner?presented:null,open,close};
}
