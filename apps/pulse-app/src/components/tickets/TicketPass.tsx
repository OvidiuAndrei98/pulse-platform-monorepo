"use client";

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {CheckCircle2,Clock3,MapPin} from 'lucide-react';
import QRCode from 'qrcode';
import {useTranslation} from 'react-i18next';
import {hasTicketCode,walletDisplayCode,walletStatusLabel,type WalletStatus} from '@packages/app-core/tickets/wallet';
import {formatTicketDate} from '@packages/app-core/tickets/design';
import {eventDirections} from '@packages/app-core/events/directions';
import {User, type Event} from '@/core/DataProvider';
import {useClientQuery} from '@/lib/useClientQuery';
import {accessHours} from '@packages/app-core/events/accessSchedule';
import {RequestError} from '@/components/ui/RequestFeedback';
import type {UserTicket} from './useWallet';
import s from './ticketPass.module.css';

export function TicketPass({ticket,status}:{ticket:UserTicket;status:WalletStatus}) {
  const {t,i18n}=useTranslation(), [result,setResult]=useState({key:'',image:'',failed:false}),[attempt,setAttempt]=useState(0);
  const keyForLocation = ticket.locationName === 'Locație în curs de confirmare' ? null : 'ticket-location:'+ticket.eventId;
  const location = useClientQuery<Event | undefined>(keyForLocation, () => User.getPublicEventById(ticket.eventId), undefined);
  const directions = location.pending || location.error ? undefined : eventDirections(location.data);
  const locationName = location.data?.locationDisputed ? location.data.locationName : ticket.locationName;
  const hours=accessHours(ticket,i18n.language);
  const viewport=useRef<HTMLDivElement>(null),pass=useRef<HTMLElement>(null);
  const key=ticket.id+':'+ticket.validationHash,hasCode=status==='active'&&hasTicketCode(ticket);
  const banner = ticket.bannerUrl;
  const hint=status==='active'?'ticketPdf.validationHint':status==='used'?'tickets.alreadyUsed':status==='expired'?'tickets.eventEnded':null;
  useLayoutEffect(()=>{
    const area=viewport.current,card=pass.current;
    if(!area||!card)return;
    const fit=()=>{
      area.style.setProperty('--pass-scale',String(Math.min(1,Math.max(1,area.clientHeight-2)/Math.max(1,card.offsetHeight))));
      const tear=card.querySelector<HTMLElement>('[data-ticket-tear]');
      if(tear)card.style.setProperty('--ticket-tear',tear.offsetTop+'px');
    };
    fit();
    const observer=new ResizeObserver(fit);
    observer.observe(area);observer.observe(card);
    return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(!hasCode)return;
    let active=true;
    QRCode.toDataURL(ticket.validationHash,{width:480,margin:4,errorCorrectionLevel:'M',color:{dark:'#000000',light:'#ffffff'}})
      .then(image=>{if(active)setResult({key,image,failed:false});})
      .catch(()=>{if(active)setResult({key,image:'',failed:true});});
    return()=>{active=false;};
  },[attempt,hasCode,key,ticket.validationHash]);
  const current=result.key===key;
  return <div ref={viewport} className={s.passViewport}><article ref={pass} className={s.pass} data-ticket-pass data-testid="ticket-pass">
    <header>
      {banner&&<img className={s.banner} src={banner} alt="" draggable={false} referrerPolicy="no-referrer"/>}
      <img className={s.logo} src="/spottr-logo-desktop.svg" width="120" height="20" alt="SPOTTR" draggable={false}/>
      <div className={s.passStatus} data-ready={status==='active'} data-testid="ticket-current-status" role="status">
        {status==='active'?<CheckCircle2 size={13} aria-hidden/>:<Clock3 size={13} aria-hidden/>}{t(walletStatusLabel(status))}
      </div>
      <p className={s.passType}>{ticket.ticketTypeName}</p>
      <h2 className={s.passTitle}>{ticket.eventTitle}</h2>
      <p className={s.passDate}>{formatTicketDate(ticket.startTime,t('date.unknown'))}</p>
      {hours&&<p className={s.passDate}>{t('studioFlow.editor.program')} · {hours}</p>}
    </header>
    <div className={s.tear} data-ticket-tear aria-hidden/>
    {hasCode?<div className={s.codeSection}>
      <p className={s.codeLabel}>{ticket.manualCode?t('ticketPdf.ticketCode'):i18n.language.startsWith("ro")?"Referință bilet":"Ticket reference"}</p>
      <div className={s.qr} data-testid="ticket-qr" aria-busy={!(current&&(result.failed||result.image))}>
        {current&&result.failed?<RequestError onRetry={()=>setAttempt(value=>value+1)}/>:
          current&&result.image?<img data-ticket-qr src={result.image} width="480" height="480" alt={t('ticketPdf.ticketQr')} draggable={false}/>:null}
      </div>
      <code className={s.codeValue} data-testid="ticket-code" style={status==='active' && ticket.manualCode ? {fontSize:'1rem',letterSpacing:1}:undefined}>{walletDisplayCode(ticket,status)}</code>
    </div>:!hint&&<p className={s.passDate}>{t('wallet.unavailableHint')}</p>}
    <footer className={s.passDetails}>
      {directions ? <a className={s.location} href={directions} target="_blank" rel="noreferrer"><MapPin size={14} aria-hidden/>{locationName}</a>
        : <span className={s.location}>{locationName}</span>}
      {hint&&<p className={s.validationHint}>{t(hint)}</p>}
    </footer>
  </article></div>;
}
