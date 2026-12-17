"use client";

import {Suspense,useEffect,useRef,useState} from 'react';
import {useRouter,useSearchParams} from 'next/navigation';
import {Copy,ExternalLink,Receipt} from 'lucide-react';
import {ApiClient,type ReadableSchema} from '@packages/api-client/client';
import {useDataProvider} from '@/core/DataProviderContext';
import {useClientQuery} from '@/lib/useClientQuery';
import {formatEventDate} from '@/features/events/dateFormat';
import {formatRon} from '@packages/app-core/events/serviceFee';
import {isVisibleTransaction,isInvoiceOrder,invoiceStatusKey,orderStatusKey,orderTotalBani,rescheduledDate} from '@packages/app-core/checkout/orderHistory';
import {useTranslation} from 'react-i18next';
import {AccountHeader} from '@/components/profile/AccountHeader';
import {IconButton} from '@/components/ui/ActionButton';
import {StatusNotice} from '@/components/ui/StatusNotice';
import {RequestError} from '@/components/ui/RequestFeedback';
import s from '@/components/profile/ProfileSettings.module.css';

type UserOrder=ReadableSchema<'UserOrderResponse'>;

export default function OrdersPage(){
  return <Suspense><MyOrders/></Suspense>;
}

function MyOrders(){
  const orderId=useSearchParams().get('orderId');
  const {user,loading}=useDataProvider(),{t}=useTranslation(),router=useRouter();
  const {data,pending,error,retry}=useClientQuery<UserOrder[]>(
    user?'invoices:'+user.properties.id:null,()=>ApiClient.instance.get('/users/me/orders'),[],10000,
  );
  const [copy,setCopy]=useState<{id:string;ok:boolean;owner:string}|null>(null);
  const owner=user?.properties.id;
  const copyID=async(id:string)=>{
    if(!owner)return;
    try{await navigator.clipboard.writeText(id);setCopy({id,ok:true,owner});}
    catch{setCopy({id,ok:false,owner});}
  };
  useEffect(()=>{if(!loading&&!user)router.replace('/login?returnTo=%2Fusers%2Fme%2Finvoices');},[loading,user,router]);
  const orders=data.filter(order=>isVisibleTransaction(order)&&(!orderId||order.id===orderId));
  return <main className="app-page-spacing mx-auto min-h-screen max-w-3xl pb-32 text-foreground" data-testid="invoices-page">
    <AccountHeader title={t('orders.title')} description={orderId?undefined:t('orders.history')}/>
    <div className="mt-5">
      {loading||!user||pending?<StatusNotice kind="loading" title={t('common.loading')}/>:
        error?<RequestError onRetry={retry}/>:
        orderId&&!orders.length?<StatusNotice kind="error" title={t('groups.orderUnavailable')}/>:
        !orders.length?<div className={s.emptyOrders}><Receipt size={22} aria-hidden/><strong>{t('orders.transactionsEmpty')}</strong><p>{t('orders.transactionsEmptyHint')}</p></div>:
        <div className={s.group+' '+s.ordersGroup}>{orders.map(order=>{
          const hasInvoice=isInvoiceOrder(order),refunded=order.status==='refunded'||Number(order.refundedAmountBani)>0;
          const payment=orderStatusKey(order.status, order.stripeRefundStatus);
          const copyState=copy?.id===order.id&&copy.owner===owner?copy:null;
          return <article key={order.id} data-testid={'invoice-'+order.id} className={s.order}>
            <div className={s.orderHead}>
              <span className={s.tile}><Receipt size={18} aria-hidden className="text-primary"/></span>
              <div className={s.orderCopy}>
                <h2>{order.eventTitle}</h2>
                <p>{formatEventDate(order.createdAt)}</p>
              </div>
              <div className={s.orderTotal}><strong>{formatRon(orderTotalBani(order)/100)}</strong><p>{t(payment)}</p></div>
            </div>
            <div className={s.orderMeta+' '+s.orderCopy}>
                {order.rescheduleRefund && <RescheduleRequest key={owner+order.id+order.startTime} order={order} reload={retry}/>}
                {order.ticketRecipients?.map((recipient,i)=><p key={i}>{t('outings.v2.'+(recipient.status==='self'?'self':recipient.status==='pending'?'pendingTicket':recipient.status==='accepted'?'acceptedTicket':recipient.status==='processing'?'processing':'returnedTicket'),{name:recipient.name})}</p>)}
                {Number(order.refundedAmountBani)>0&&<p>{t('orders.refundedAmount',{amount:formatRon(Number(order.refundedAmountBani)/100)})}</p>}
                {hasInvoice&&(order.invoiceDocumentUrl?
                  <DocumentAction href={order.invoiceDocumentUrl} label={[t('profileWallet.invoice'),order.invoiceSeries,order.invoiceNumber].filter(Boolean).join(' ')}/>:
                  <p>{t('profileWallet.invoice')} · {t('orders.invoiceStatus.'+invoiceStatusKey(order.invoiceStatus))}</p>)}
                {hasInvoice&&refunded&&(order.refundInvoiceDocumentUrl?
                  <DocumentAction href={order.refundInvoiceDocumentUrl} label={[t('orders.storno'),order.refundInvoiceSeries,order.refundInvoiceNumber].filter(Boolean).join(' ')}/>:
                  <p>{t('orders.refundInvoiceStatus.'+invoiceStatusKey(order.refundInvoiceStatus))}</p>)}
            </div>
            <div className={s.orderFoot}>
              <div className={s.orderCopy}>
                <p>{t('profileWallet.orderId')}</p>
                <code className={s.orderReference} data-testid={'order-reference-'+order.id}>{order.id}</code>
              </div>
              <IconButton tone="ghost" label={t('profileWallet.copyOrder')} data-testid={'order-copy-'+order.id} onClick={()=>void copyID(order.id)}><Copy size={17} aria-hidden/></IconButton>
            </div>
            {copyState&&<div className={s.orderMeta+' '+s.orderCopy}><p role="status">{t(copyState.ok?'profileWallet.orderCopied':'feedback.actionFailed')}</p></div>}
          </article>;
        })}</div>}
    </div>
  </main>;
}

function RescheduleRequest({order, reload}: {order: UserOrder; reload: () => void}) {
  const {t, i18n} = useTranslation();
  const [state, setState] = useState<'idle'|'confirm'|'sending'|'sent'|'error'>('idle');
  const lock = useRef(false);
  const sending = state === 'sending';
  const sent = state === 'sent' || order.rescheduleRefund === 'requested';
  async function send() {
    if (lock.current || state !== 'confirm' || sent) return;
    lock.current = true;
    setState('sending');
    try {
      const response = await ApiClient.instance.post('/users/me/orders/{id}/reschedule-refund', {
        params: {path: {id: order.id}}, body: {confirmed: true, startTime: order.startTime},
      });
      setState(response.requested ? 'sent' : 'error');
    } catch {
      setState('error');
    } finally {
      lock.current = false;
    }
  }
  return <div className="my-2 space-y-1" aria-live="polite">
    <p>{t('orders.moved', {date: rescheduledDate(order.startTime, i18n.language)})}</p>
    {sent ? <p>{t('orders.requestSent')}</p> : state === 'error' ? <>
      <p>{t('orders.requestError')}</p>
      <button type="button" className={s.documentAction} onClick={reload}>{t('orders.refreshOrders')}</button>
    </> :
      state === 'idle' ? <button type="button" className={s.documentAction} onClick={() => setState('confirm')}>{t('orders.requestRefund')}</button> :
        <>
          <p>{t('orders.confirmRefund')}</p>
          <div className="flex flex-wrap gap-4">
            <button type="button" disabled={sending} className={s.documentAction} onClick={() => void send()}>{t(sending ? 'common.loading' : 'orders.sendRequest')}</button>
            <button type="button" disabled={sending} onClick={() => setState('idle')}>{t('common.cancel')}</button>
          </div>
        </>}
  </div>;
}

function DocumentAction({href,label}:{href:string;label:string}){
  return <a className={s.documentAction} href={href} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden/>{label}</a>;
}
