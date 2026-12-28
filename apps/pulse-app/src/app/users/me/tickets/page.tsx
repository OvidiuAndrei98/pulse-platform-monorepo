"use client";

import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {ChevronRight,Ticket} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {walletDate,walletGroups,walletMonths,walletStatus} from '@packages/app-core/tickets/wallet';
import {useDataProvider} from '@/core/DataProviderContext';
import {useNavigationState} from '@/lib/navigation/useNavigationState';
import {AccountHeader} from '@/components/profile/AccountHeader';
import {RequestError} from '@/components/ui/RequestFeedback';
import {Skeleton} from '@/components/ui/loading';
import {ActionLink} from '@/components/ui/ActionButton';
import {TicketPreview} from '@/components/tickets/TicketPreview';
import {WalletSummary} from '@/components/tickets/WalletSummary';
import {useWallet,type WalletGroup} from '@/components/tickets/useWallet';
import s from '@/components/tickets/wallet.module.css';

type Tab='active'|'history'|'used'|'expired';

export default function TicketsPage() {
  const {user,loading}=useDataProvider(),{t,i18n}=useTranslation(),router=useRouter();
  const owner=user?.properties.id,wallet=useWallet(owner),{tickets,now,viewer}=wallet;
  const [tab,setTab]=useNavigationState<Tab>('tickets-tab:'+(owner??'guest'),'active');
  const [openMonths,setOpenMonths]=useState<Record<string,boolean>>({});
  useEffect(()=>{
    if(!loading&&!user)router.replace('/login?returnTo=%2Fusers%2Fme%2Ftickets');
  },[loading,router,user]);
  useEffect(()=>setOpenMonths({}),[owner]);
  const active=walletGroups(tickets,'active',now),history=walletGroups(tickets,'history',now);
  const sum=(groups:WalletGroup[])=>groups.reduce((count,group)=>count+group.tickets.length,0);
  const months=walletMonths(history.filter(group=>tab==='history'||group.tickets.some(ticket=>walletStatus(ticket,now)===tab)),i18n.language);
  const pending=loading||!owner||wallet.pending,error=wallet.error;
  const empty=tab==='active'?!active.length:!months.length;
  return <main className={'app-page-spacing mx-auto max-w-3xl pb-32 text-foreground '+s.inventory} data-testid="tickets-page">
    <div className={s.inventoryHeader} data-testid="tickets-sticky-header">
      <AccountHeader title={t('tickets.title')} description={pending?t('common.loading'):error?undefined:t('tickets.count',{count:tickets.length})}/>
      <div className={s.inventoryTabs} data-testid="tickets-switch" role="group" aria-label={t('tickets.title')}>
        {(['active','history'] as const).map(item=>{
          const selected=item==='active'?tab==='active':tab!=='active',count=sum(item==='active'?active:history);
          return <button key={item} type="button" aria-pressed={selected} data-testid={'tickets-tab-'+item} onClick={()=>setTab(item)}
            className={'flex min-h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-primary '+(selected?'bg-[var(--ui-action)] text-white':'text-muted-foreground')}>
            {t('tickets.'+item)}{!pending&&!error&&<span className="rounded-full bg-black/20 px-2 py-0.5 text-[11px] tabular-nums">{count}</span>}
          </button>;
        })}
      </div>
    </div>
    {tab!=='active'&&<div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t('tickets.history')}>
      {(['history','used','expired'] as const).map(item=><button key={item} type="button" data-testid={'tickets-filter-'+item}
        aria-pressed={tab===item} onClick={()=>setTab(item)} className={'min-h-10 rounded-full border px-4 text-xs font-semibold '+(tab===item?'border-white/25 bg-white/10':'border-transparent text-muted-foreground')}>
        {t(item==='history'?'tickets.allHistory':'tickets.'+item)}
      </button>)}
    </div>}
    {!!wallet.refreshError&&!error&&<div role="status" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      {i18n.language.startsWith("ro")?"Se afișează ultima stare cunoscută.":"Showing the last known ticket status."}
      <button type="button" className="min-h-11 text-primary" onClick={()=>void wallet.retry()}>{t("common.retry")}</button>
    </div>}
    {pending?<div className="mt-6 grid gap-4" role="status" aria-label={t('common.loading')}><Skeleton className="h-48 rounded-3xl"/><Skeleton className="h-48 rounded-3xl"/></div>:
      error?<RequestError className="mt-7" onRetry={()=>void wallet.retry()}/>:
      empty?<div data-testid={tab==='active'?'tickets-empty-active':'tickets-empty-history'} className="mt-7 px-5 py-7 text-center">
        <Ticket className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden/>
        <h2 className="mt-3 text-lg font-semibold">{t(tab==='active'?'profileWallet.noActive':'tickets.noHistory')}</h2>
        <p className="mt-2 text-sm leading-5 text-muted-foreground">{t(tab==='active'?(tickets.length?'profileWallet.noActiveHint':'profileWallet.noTicketsHint'):'tickets.emptyHint')}</p>
        {tab==='active'&&<ActionLink tone="secondary" href="/events" className="mt-4">{t('tickets.exploreEvents')}</ActionLink>}
      </div>:
      tab==='active'?<div className="mt-3 grid gap-4" data-testid="tickets-active-list">
        {active.map(group=><WalletSummary key={group.eventId} group={group} now={now} onOpen={wallet.open}/>)}
      </div>:<div className="mt-3 space-y-4" data-testid="tickets-history-list">
        {months.map((month,index)=>{
          const expanded=openMonths[month.key]??index===0;
          return <section key={month.key}>
            <button type="button" data-testid={'tickets-month-'+month.key} aria-expanded={expanded}
              onClick={()=>setOpenMonths(values=>({...values,[month.key]:!expanded}))} className="flex min-h-12 w-full items-center justify-between gap-3 text-left">
              <span className="capitalize">{month.label}</span><span className="text-sm text-muted-foreground">{t('tickets.eventsCount',{count:month.groups.length})}</span>
            </button>
            {expanded&&<div className="grid gap-2">
              {month.groups.map(group=>{
                const event=group.tickets[0]!,date=walletDate(event.startTime,i18n.language);
                const used=group.tickets.filter(ticket=>walletStatus(ticket,now)==='used').length;
                const expired=group.tickets.filter(ticket=>walletStatus(ticket,now)==='expired').length;
                return <button type="button" key={group.eventId} data-testid={'tickets-event-'+group.eventId} data-ticket-event={group.eventId}
                  className="flex min-h-16 w-full items-center gap-3 rounded-2xl bg-white/5 px-4 py-3 text-left" onClick={()=>wallet.open(group,group.tickets.length>1?'picker':'qr')}>
                  <span className="min-w-0 flex-1"><strong className="block break-words">{event.eventTitle}</strong>
                    <span className="mt-1 block text-xs text-muted-foreground">{[date.heading,event.locationName,t('userProfile.ticketCount',{count:group.tickets.length}),used?used+' '+t('tickets.used'):'',expired?expired+' '+t('tickets.expired'):''].filter(Boolean).join(' · ')}</span>
                  </span><ChevronRight size={17} className="shrink-0 text-muted-foreground" aria-hidden/>
                </button>;
              })}
            </div>}
          </section>;
        })}
      </div>}
    {viewer&&<TicketPreview stale={!!wallet.refreshError} key={viewer.owner+':'+viewer.event.eventId} owner={viewer.owner} initialId={viewer.id} initialMode={viewer.mode}
      event={viewer.event} tickets={tickets.filter(ticket=>ticket.eventId===viewer.event.eventId)} now={now} onClose={wallet.close}/>}
  </main>;
}
