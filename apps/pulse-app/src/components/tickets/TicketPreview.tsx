"use client";

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowLeft,Check,ChevronDown,ChevronLeft,ChevronRight,X,Zap} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {offsetToRevealTicket,hasTicketCode,reconcileWalletTickets,rememberWalletTicket,walletDate,walletStatus,walletStatusLabel,type TicketViewerMode} from '@packages/app-core/tickets/wallet';
import {canOfferTransfer} from '@packages/app-core/outings/model';
import {Drawer,DrawerContent,DrawerHandle,DrawerTitle} from '@/components/ui/drawer';
import {ActionButton,IconButton} from '@/components/ui/ActionButton';
import {useTicketBrightness} from '@/lib/native/useTicketBrightness';
import Link from 'next/link';
import {TicketPass} from './TicketPass';
import {TicketPdfButton} from './TicketPdfButton';
import {WalletAction} from './WalletAction';
import type {UserTicket} from './useWallet';
import s from './ticketPass.module.css';

type Props={
  stale?:boolean;
  ticket?:UserTicket;tickets?:UserTicket[];event?:Pick<UserTicket,'eventId'|'eventTitle'|'startTime'>;initialId?:string;
  owner?:string;initialMode?:TicketViewerMode;now?:number;onSelect?:(ticket:UserTicket)=>void;onClose:()=>void;
};
const empty:UserTicket[]=[];

export function TicketPreview({ticket,tickets=ticket?[ticket]:empty,event,initialId,initialMode='qr',owner,now=Date.now(),stale,onSelect,onClose}:Props) {
  const {t,i18n}=useTranslation();
  const [context]=useState(()=>event??ticket??tickets[0]),[id,setId]=useState(initialId??ticket?.id??'');
  const [mode,setMode]=useState(initialMode),[hasQrView,setHasQrView]=useState(initialMode==='qr'),[visitedPicker,setVisitedPicker]=useState(initialMode==='picker');
  const [open,setOpen]=useState(true),[desktop,setDesktop]=useState(()=>typeof window!=='undefined'&&matchMedia('(min-width:768px)').matches);
  const origin=useRef<HTMLElement|null>(typeof document!=='undefined'?document.activeElement as HTMLElement:null);
  const panel=useRef<HTMLDivElement>(null),list=useRef<HTMLDivElement>(null),pickerBack=useRef<HTMLButtonElement>(null),pickerTrigger=useRef<HTMLButtonElement>(null);
  const closeRef=useRef(onClose),dismissed=useRef(false),order=useRef<string[]>([]),pointer=useRef<{x:number;y:number}|null>(null),focusOnMode=useRef(false);
  closeRef.current=onClose;
  const rows=reconcileWalletTickets(order.current,tickets,context?.eventId??'');
  useLayoutEffect(()=>{order.current=rows.map(row=>row.id);},[rows]);
  const index=rows.findIndex(row=>row.id===id),selected=index<0?undefined:rows[index];
  const pdfTicket=useRef<UserTicket|undefined>(undefined);
  pdfTicket.current=open?selected:undefined;
  useEffect(()=>()=>{pdfTicket.current=undefined;},[]);
  const showPicker=mode==='picker',hasCode=!!selected&&hasTicketCode(selected)&&walletStatus(selected,now)==='active';
  const brightness=useTicketBrightness(open&&!showPicker&&hasCode);
  const date=walletDate(context?.startTime??'',i18n.language);
  const finishClose=()=>{if(!dismissed.current){dismissed.current=true;closeRef.current();}};
  useEffect(()=>{
    const mq=matchMedia('(min-width:768px)'),changed=()=>setDesktop(mq.matches);
    mq.addEventListener('change',changed);
    return()=>mq.removeEventListener('change',changed);
  },[]);
  useEffect(()=>{
    if(open)return;
    const frame=requestAnimationFrame(()=>{
      void Promise.allSettled((panel.current?.getAnimations()??[]).map(animation=>animation.finished)).then(finishClose);
    });
    return()=>cancelAnimationFrame(frame);
    // The animation and mode are unrelated to the stable close callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[open]);
  useLayoutEffect(()=>{
    if(mode==='picker'&&list.current){
      const row=[...list.current.children].find(node=>node.getAttribute('data-ticket-choice')===id) as HTMLElement|undefined;
      const scroll=list.current;
      if(row)scroll.scrollTop=offsetToRevealTicket(scroll.scrollTop,scroll.clientHeight,row.offsetTop,row.offsetHeight);
    }
    if(focusOnMode.current){
      focusOnMode.current=false;
      (mode==='picker'?pickerBack.current:pickerTrigger.current)?.focus({preventScroll:true});
    }
    // Only on entry to the mode. ID/rows are sampled, not dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[mode]);
  const change=(row:UserTicket)=>{
    if(!open)return;
    if(owner)rememberWalletTicket(owner,row.eventId,row.id);
    setId(row.id);onSelect?.(row);
  };
  const move=(direction:number)=>{const next=index>=0?rows[index+direction]:undefined;if(next)change(next);};
  const showList=()=>{setVisitedPicker(true);focusOnMode.current=true;setMode('picker');};
  const showQr=()=>{setHasQrView(true);focusOnMode.current=true;setMode('qr');};
  return <Drawer open={open} direction={desktop?'right':'bottom'} historyBack={false} modal fixed autoFocus scrollLockTimeout={0}
    onOpenChange={visible=>{if(!visible)setOpen(false);}}
    onAnimationEnd={visible=>{if(!visible)finishClose();}} shouldScaleBackground={false} closeThreshold={.35}>
    <DrawerContent ref={panel} showHandle={false} aria-describedby={undefined}
      className={s.drawer} onCloseAutoFocus={event=>{event.preventDefault();if(origin.current?.isConnected)origin.current.focus({preventScroll:true});}}>
      {!desktop&&<DrawerHandle className={s.grab} preventCycle/>}
      <div className={s.viewer} data-testid="ticket-preview" data-ticket-preview={selected?.id??id}>
        <header className={s.viewerHeader}>
          {showPicker&&hasQrView&&<ActionButton ref={pickerBack} className="ui-icon-button" tone="secondary" aria-label={t('wallet.backToTicket')} data-testid="ticket-picker-back" onClick={showQr}><ArrowLeft size={20}/></ActionButton>}
          {!showPicker&&hasCode?<div className={s.intro}>
            <p className={s.eyebrow}>{t('tickets.yourEntrance')}</p>
            <DrawerTitle className={s.entranceTitle}>{t('tickets.showAtDoor')}</DrawerTitle>
          </div>:<DrawerTitle className={s.heading}>{t(showPicker?'tickets.chooseTicket':'wallet.viewerTitle')}</DrawerTitle>}
          <IconButton tone="secondary" label={t('wallet.closeViewer')} data-testid="ticket-viewer-close" onClick={()=>setOpen(false)}><X size={20}/></IconButton>
        </header>
        <div className={s.body}>
          {visitedPicker&&<div data-testid="ticket-picker" className={s.picker} data-visible={showPicker} inert={!showPicker} aria-hidden={!showPicker}>
            <div className={s.context}><strong>{context?.eventTitle}</strong><p>{[[date.heading,date.year].filter(Boolean).join(' '),date.clock,t('userProfile.ticketCount',{count:rows.length})].filter(Boolean).join(' · ')}</p></div>
            <div ref={list} data-testid="ticket-picker-scroll" className={s.choices}>
              {!rows.length&&<p className={s.empty}>{t('wallet.unavailableHint')}</p>}
              {rows.map((row,i)=><button type="button" className={s.choice} data-ticket-choice={row.id} key={row.id} data-testid={'ticket-picker-'+row.id}
                aria-label={t('tickets.ticketNumber',{count:i+1})+' · '+row.ticketTypeName+' · '+t(walletStatusLabel(walletStatus(row,now)))}
                aria-pressed={id===row.id} onClick={()=>{change(row);showQr();}}>
                <span className={s.ordinal}>{String(i+1).padStart(2,'0')}</span>
                <span className={s.choiceText}><strong>{row.ticketTypeName}</strong><small data-ready={walletStatus(row,now)==='active'}>{t(walletStatusLabel(walletStatus(row,now)))}</small></span>
                {id===row.id&&<Check size={18} aria-hidden/>}
              </button>)}
            </div>
          </div>}
          {!showPicker&&<>
            {rows.length>1&&index>=0&&<div className={s.paging} data-testid="ticket-paging">
              <IconButton tone="secondary" label={t('tickets.previousTicket')} data-testid="ticket-previous" disabled={index<=0} onClick={()=>move(-1)}><ChevronLeft size={19}/></IconButton>
              <ActionButton ref={pickerTrigger} size="compact" tone="ghost" aria-label={t('tickets.chooseTicket')} data-testid="ticket-picker-toggle" onClick={showList}>
                {t('tickets.ticketPosition',{current:index+1,total:rows.length})}<ChevronDown size={15}/>
              </ActionButton>
              <IconButton tone="secondary" label={t('tickets.nextTicket')} data-testid="ticket-next" disabled={index>=rows.length-1} onClick={()=>move(1)}><ChevronRight size={19}/></IconButton>
            </div>}
            <div className={s.qrStage} data-testid="ticket-fit-area" data-vaul-no-drag
              onTouchStart={event=>{const touch=event.touches[0];pointer.current=!desktop&&touch?{x:touch.clientX,y:touch.clientY}:null;}}
              onTouchEnd={event=>{const from=pointer.current,touch=event.changedTouches[0];pointer.current=null;
                if(from&&touch&&Math.abs(touch.clientX-from.x)>Math.max(45,2*Math.abs(touch.clientY-from.y)))move(touch.clientX<from.x?1:-1);}}>
              {selected?<TicketPass ticket={selected} status={walletStatus(selected,now)}/>:
                <div className={s.empty}><strong>{t('wallet.unavailable')}</strong><p>{t('wallet.unavailableHint')}</p>
                  {rows.length>0&&<ActionButton tone="secondary" onClick={showList}>{t('tickets.chooseTicket')}</ActionButton>}
                </div>}
            </div>
            {selected&&(hasCode||canOfferTransfer(selected))&&<div className={s.actions}>
              {brightness&&<p className={s.brightness} data-testid="ticket-brightness-hint"><Zap size={13} aria-hidden/>{t('tickets.autoBrightness')}</p>}
              {stale&&<p role="status" className={s.walletHint}>{i18n.language.startsWith("ro")?"Ultima stare cunoscută. Nu am putut actualiza biletul.":"Last known status. Ticket refresh failed."}</p>}
              {selected.transferBlocked&&<p className={s.walletHint} data-testid="transfer-blocked">{t('outings.v2.offlineTransferClosed')}</p>}
              {!stale&&hasCode&&!!selected.walletProviders?.length&&<WalletAction ticket={selected}/>}
              <div className={s.tools}>
              {!stale&&!selected.transferBlocked&&canOfferTransfer(selected)&&<Link className={s.transfer} data-testid="ticket-transfer" href={'/ticket-transfers?ticket='+selected.id}
                onClick={()=>setOpen(false)}>{t('outings.transferTitle')}</Link>}
              {hasCode&&<TicketPdfButton key={selected.id} ticket={selected} className={s.download}
                isCurrent={()=>pdfTicket.current?.id===selected.id&&pdfTicket.current?.validationHash===selected.validationHash}/>}
              </div>
            </div>}
          </>}
        </div>
      </div>
    </DrawerContent>
  </Drawer>;
}
