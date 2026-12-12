"use client";

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {CheckCircle2,Clock3,MapPin} from 'lucide-react';
import QRCode from 'qrcode';
import {useTranslation} from 'react-i18next';
import {hasTicketCode,walletDisplayCode,walletStatusLabel,type WalletStatus} from '@packages/app-core/tickets/wallet';
import {formatTicketDate} from '@packages/app-core/tickets/design';
import {RequestError} from '@/components/ui/RequestFeedback';
import type {UserTicket} from './useWallet';
import s from './ticketPass.module.css';

export function TicketPass({ticket,status}:{ticket:UserTicket;status:WalletStatus}) {
  const {t}=useTranslation(), [result,setResult]=useState({key:'',image:'',failed:false}),[attempt,setAttempt]=useState(0);
  const viewport=useRef<HTMLDivElement>(null),pass=useRef<HTMLElement>(null);
  const key=ticket.id+':'+ticket.validationHash,hasCode=hasTicketCode(ticket);
  const hint=status==='active'?'ticketPdf.validationHint':status==='used'?'tickets.alreadyUsed':status==='expired'?'tickets.eventEnded':null;
  useLayoutEffect(()=>{
    const area=viewport.current,card=pass.current;
    if(!area||!card)return;
    const fit=()=>area.style.setProperty('--pass-scale',String(Math.min(1,Math.max(1,area.clientHeight-2)/Math.max(1,card.offsetHeight))));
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
      <img className={s.logo} src="/spottr-logo-desktop.svg" width="120" height="20" alt="SPOTTR" draggable={false}/>
      <div className={s.passStatus} data-ready={status==='active'} data-testid="ticket-current-status" role="status">
        {status==='active'?<CheckCircle2 size={13} aria-hidden/>:<Clock3 size={13} aria-hidden/>}{t(walletStatusLabel(status))}
      </div>
      <p className={s.passType}>{ticket.ticketTypeName}</p>
      <h2 className={s.passTitle}>{ticket.eventTitle}</h2>
      <p className={s.passDate}>{formatTicketDate(ticket.startTime,t('date.unknown'))}</p>
    </header>
    <div className={s.tear} aria-hidden/>
    {hasCode?<div className={s.codeSection}>
      <p className={s.codeLabel}>{t('ticketPdf.ticketCode')}</p>
      <div className={s.qr} data-testid="ticket-qr" aria-busy={!(current&&(result.failed||result.image))}>
        {current&&result.failed?<RequestError onRetry={()=>setAttempt(value=>value+1)}/>:
          current&&result.image?<img data-ticket-qr src={result.image} width="480" height="480" alt={t('ticketPdf.ticketQr')} draggable={false}/>:null}
      </div>
      <code className={s.codeValue} data-testid="ticket-code" style={status==='active' && ticket.manualCode ? {fontSize:'1rem',letterSpacing:1}:undefined}>{walletDisplayCode(ticket,status)}</code>
    </div>:<p className={s.passDate}>{t('wallet.unavailableHint')}</p>}
    <footer className={s.passDetails}>
      <a className={s.location} href={'https://maps.google.com/?q='+encodeURIComponent(ticket.locationName)} target="_blank" rel="noreferrer"><MapPin size={14} aria-hidden/>{ticket.locationName}</a>
      {hint&&<p className={s.validationHint}>{t(hint)}</p>}
    </footer>
  </article></div>;
}
