"use client";
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useHydratedTranslation as useTranslation } from '@/lib/useHydratedTranslation';
import { isOutingId } from '@packages/app-core/outings/model';
import { useDataProvider } from '@/core/DataProviderContext';
import { ActionButton } from '@/components/ui/ActionButton';
import { TicketTransfers } from './TicketTransfers';
import { useOutings } from './useOutings';
import { AccountHeader } from '@/components/profile/AccountHeader';

export default function TicketTransfersPage() {
  const {user}=useDataProvider(),params=useSearchParams();
  return <Transfers key={(user?.properties.id??'guest')+':'+params.toString()}/>;
}
function Transfers() {
  const model=useOutings('transfers'),{t}=useTranslation(),params=useSearchParams(),ticket=params.get('ticket');
  return <main data-testid="ticket-transfers-page" className="app-page-spacing mx-auto w-full max-w-3xl space-y-6 pb-32">
    <AccountHeader title={t('outings.transfers')}/>
    {!model.user?<Link href="/login" className="text-primary underline">{t('nav.profile')}</Link>:<>
      {model.error&&<p role="alert" className="text-destructive">{t(model.error)}</p>}{model.notice&&<p role="status">{t(model.notice)}</p>}
      {model.pending?<p role="status">{t('common.loading')}</p>:<TicketTransfers model={model} initialTicketId={isOutingId(ticket)?ticket:undefined}/>}
      <ActionButton tone="ghost" busy={model.refreshing} disabled={model.working} onClick={()=>void model.store.load()}>{t('outings.refresh')}</ActionButton>
    </>}
  </main>;
}
