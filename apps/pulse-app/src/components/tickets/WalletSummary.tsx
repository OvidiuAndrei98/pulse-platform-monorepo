"use client";

import {useLayoutEffect,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight,Clock3,MapPin,QrCode,Ticket} from 'lucide-react';
import {hasTicketCode,walletDate,walletStatus,type TicketViewerMode} from '@packages/app-core/tickets/wallet';
import {nearestWalletCard,readWalletRailSelection,rememberWalletRailSelection,walletRailGeometry} from '@packages/app-core/tickets/walletRail';
import {useTranslation} from 'react-i18next';
import {ActionButton,IconButton} from '@/components/ui/ActionButton';
import type {WalletGroup} from './useWallet';
import s from './wallet.module.css';

type Open=(group:WalletGroup,mode:TicketViewerMode)=>void;

export function WalletSummary({group,now,onOpen,testID}:{group:WalletGroup;now:number;onOpen:Open;testID?:string}) {
  const {t,i18n}=useTranslation(),event=group.tickets[0]!,count=group.tickets.length;
  const ready=group.tickets.filter(ticket=>walletStatus(ticket,now)==='active').length;
  const types=[...new Set(group.tickets.map(ticket=>ticket.ticketTypeName))];
  const date=walletDate(event.startTime,i18n.language),tear=useRef<HTMLDivElement>(null),card=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const el=card.current,separator=tear.current;
    if(!el||!separator)return;
    const resize=()=>el.style.setProperty('--wallet-tear',separator.offsetTop+'px');
    resize();const observer=new ResizeObserver(resize);observer.observe(el);observer.observe(separator.parentElement!);
    return()=>observer.disconnect();
  },[]);
  const scope=testID??'tickets-event-'+group.eventId;
  return <article ref={card} className={s.card} data-ticket-event={group.eventId} data-testid={scope}>
    <div className={s.skin} aria-hidden />
    <div className={s.cardBody}>
      <div className={s.cardTop}>
        <img src="/spottr-logo-desktop.svg" width="93" height="20" alt="SPOTTR" draggable={false}/>
        {ready===count&&<span className={s.ready}>{t('wallet.ready')}</span>}
      </div>
      <div className={s.summary}>
        <div className={s.date} aria-label={[date.day,date.month,date.year].join(' ')}>
          <strong>{date.day}</strong><span>{date.month} <small>{date.year}</small></span>
        </div>
        <div className={s.event}>
          <h3>{event.eventTitle}</h3>
          <p><MapPin size={13} aria-hidden/>{event.locationName}</p>
          <p><Clock3 size={13} aria-hidden/>{date.time}</p>
        </div>
      </div>
      {ready>0&&ready<count&&<span className={s.ready}>{t('tickets.readyCount',{count:ready})}</span>}
    </div>
    <div ref={tear} className={s.tear} aria-hidden/>
    <div className={s.footer}>
      <button type="button" className={s.count} data-testid={scope+'-count'}
        aria-label={t('userProfile.ticketCount',{count})+' · '+event.eventTitle} onClick={()=>onOpen(group,count>1?'picker':'qr')}>
        <Ticket size={17} aria-hidden/>
        <span><strong>{t('userProfile.ticketCount',{count})}</strong><small>{types.length===1?types[0]:t('wallet.types',{count:types.length})}</small></span>
      </button>
      <ActionButton type="button" className={s.qrAction} data-testid={'tickets-qr-'+group.eventId} onClick={()=>onOpen(group,'qr')}
        aria-label={t(group.tickets.some(hasTicketCode)?'tickets.showQr':'wallet.unavailable')+' · '+event.eventTitle}>
        <QrCode size={16} aria-hidden/>{t(group.tickets.some(hasTicketCode)?'tickets.showQr':'wallet.unavailable')}
      </ActionButton>
    </div>
  </article>;
}

function railStorage(){
  try{return window.sessionStorage;}catch{return undefined;}
}

export function ProfileWalletRail({groups,now,onOpen,owner}:{groups:WalletGroup[];now:number;onOpen:Open;owner:string}){
  const {t}=useTranslation(),rail=useRef<HTMLDivElement>(null),host=useRef<HTMLDivElement>(null);
  const event=useRef<string|undefined>(undefined),[index,setIndex]=useState(0);
  const [dimensions,setDimensions]=useState({width:0,gutter:20});
  const signature=groups.map(group=>group.eventId).join(',');
  const geometry=walletRailGeometry(dimensions.width,dimensions.gutter,groups.length);
  const move=(next:number,smooth:boolean)=>{
    if(!rail.current)return;
    rail.current.scrollTo({left:geometry.offsets[next]??0,behavior:smooth&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
  };
  useLayoutEffect(()=>{
    const viewport=rail.current,inline=host.current;
    if(!viewport||!inline)return;
    const measure=()=>{
      const width=viewport.clientWidth,gutter=Math.max(0,(width-inline.clientWidth)/2);
      setDimensions(old=>old.width===width&&old.gutter===gutter?old:{width,gutter});
    };
    measure();const observer=new ResizeObserver(measure);observer.observe(viewport);observer.observe(inline);return()=>observer.disconnect();
  },[groups.length>1]);
  const setPosition=(index:number)=>{
    const selected=groups[index]?.eventId;
    if(selected&&selected!==event.current)rememberWalletRailSelection(owner,selected,railStorage());
    event.current=selected;setIndex(index);
  };
  useLayoutEffect(()=>{
    const saved=event.current??readWalletRailSelection(owner,railStorage());
    const next=Math.max(0,groups.findIndex(group=>group.eventId===saved));
    if(dimensions.width>0)move(next,false);
    setPosition(next);
    // Only viewport/identity changes reposition the rail, never status polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[signature,dimensions,owner]);
  if(groups.length===1)return <WalletSummary group={groups[0]} now={now} onOpen={onOpen} testID="profile-featured-pass"/>;
  if(!groups.length)return null;
  return <div ref={host} data-testid="profile-ticket-carousel" className={s.carousel}>
    <div ref={rail} className={s.rail} data-testid="profile-ticket-rail" data-active-event={groups[index]?.eventId}
      style={{'--wallet-gutter':dimensions.gutter+'px','--wallet-card-width':dimensions.width>0?geometry.cardWidth+'px':'calc(100% - 52px)'} as React.CSSProperties}
      onScroll={()=>{
        const el=rail.current;
        if(!el)return;
        setPosition(nearestWalletCard(el.scrollLeft,geometry.offsets));
      }}>
      {groups.map(group=><div key={group.eventId}><WalletSummary group={group} now={now} onOpen={onOpen}/></div>)}
    </div>
    <div className={s.carouselFooter}>
      <IconButton tone="ghost" label={t('tickets.previousEvent')} data-testid="profile-ticket-prev" disabled={index===0} onClick={()=>move(index-1,true)}><ChevronLeft size={17}/></IconButton>
      <IconButton tone="ghost" label={t('tickets.nextEventInList')} data-testid="profile-ticket-next" disabled={index===groups.length-1} onClick={()=>move(index+1,true)}><ChevronRight size={17}/></IconButton>
    </div>
  </div>;
}
