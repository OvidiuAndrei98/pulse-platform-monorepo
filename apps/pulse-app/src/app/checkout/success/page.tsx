"use client";

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, LoaderCircle, Ticket } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ApiClient, type ReadableSchema } from '@packages/api-client/client';
import { checkPaymentConfirmation, type ConfirmationResult } from '@packages/app-core/checkout/confirmation';
import { validCheckoutSession } from '@packages/app-core/checkout/nativeReturn';
import { useDataProvider } from '@/core/DataProviderContext';
import { ModalFrame } from '@/components/ui/ModalFrame';
import { TicketPreview } from '@/components/tickets/TicketPreview';
import { WalletAction } from '@/components/tickets/WalletAction';
import { PaymentSuccessCheck } from '@/features/checkout/CheckoutSuccessTicket';
import { resultPresentation } from '@/features/checkout/resultPresentation';
import styles from '@/features/checkout/checkoutResult.module.css';

type Status = 'guarding' | 'checking' | 'invalid' | 'refunded' | ConfirmationResult;
type UserTicket = ReadableSchema<'UserTicketResponse'>;

export default function CheckoutSuccessPage() { return <Suspense fallback={null}><CheckoutResult/></Suspense>; }

function CheckoutResult() {
  const search = useSearchParams().toString();
  const { user, loading, getToken } = useDataProvider(), router = useRouter(), { t } = useTranslation();
  const accountId = user?.properties.id ?? null, token = getToken();
  const [status, setStatus] = useState<Status>('guarding'), [attempt, setAttempt] = useState(0);
  const [purchase, setPurchase] = useState<{eventId:string;sessionId:string;orderId?:string}>();
  const [tickets, setTickets] = useState<UserTicket[]>([]), [viewer, setViewer] = useState(false);
  const [presented, setPresented] = useState(false), [foreground, setForeground] = useState(false);
  const consumed = useRef(false), terminal = useRef(false);
  const [scope,setScope]=useState(accountId+':'+token+':'+search);
  useEffect(()=>{setScope(accountId+':'+token+':'+search);setStatus('guarding');setPurchase(undefined);setTickets([]);setViewer(false);consumed.current=false;terminal.current=false;},[accountId,token,search]);

  useEffect(() => {
    const update = () => setForeground(document.visibilityState === 'visible');
    update(); document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  useEffect(() => {
    if (loading) return;
    let active = true;
    const current = () => active && getToken() === token;
    const params = new URLSearchParams(search), sessionId = params.get('session_id'), eventId = params.get('event_id');
    void (async () => {
      if (!validCheckoutSession(sessionId) || !eventId || !/^[\da-f-]{36}$/i.test(eventId)) { if(current())setStatus('invalid'); return; }
      // Guard before any loader or payment request, including an offline return.
      const disposition = await resultPresentation.read(accountId, sessionId!);
      if (!current()) return;
      if (disposition) { router.replace('/events'); return; }
      setPurchase({eventId,sessionId:sessionId!});
      if (!terminal.current) setStatus('checking');
      let refunded = false;
      const result = await checkPaymentConfirmation(async () => {
        const response = await ApiClient.instance.post('/checkout/reconcile', {body:{sessionId:sessionId!,eventId}});
        if (current() && response.orderId) setPurchase({eventId,sessionId:sessionId!,orderId:response.orderId});
        if(response.status==='refunded')refunded=true;
        return response;
      },current,undefined,attempt ? 1 : 4);
      if (!current() || !result || terminal.current && result !== 'completed') return;
      if (result === 'completed') terminal.current = true;
      setStatus(refunded?'refunded':result);
    })().catch(() => { if(current())setStatus(terminal.current?'completed':'unavailable'); });
    return () => {active=false;};
  }, [loading, accountId, token, getToken, router, attempt, search]);

  useEffect(() => {
    if(status!=='completed'||!user||!purchase?.orderId)return;
    let active=true;
    const current=()=>active&&getToken()===token;
    const read=async()=>{
      try {
        const rows=await ApiClient.instance.get('/users/me/tickets');
        if(current())setTickets((rows as UserTicket[]).filter(ticket=>ticket.orderId===purchase.orderId&&ticket.eventId===purchase.eventId));
      }catch{/* Paid remains paid; failed ticket reads cannot authorize another charge. */}
    };
    void read();
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void read();},5000);
    return()=>{active=false;clearInterval(timer);};
  },[status,purchase?.orderId,purchase?.eventId,user,token,getToken]);

  const final=status==='completed'&&(!user||tickets.length>0);
  useEffect(()=>{
    if(!final||!presented||!foreground||!purchase||consumed.current||getToken()!==token)return;
    consumed.current=true;
    void Promise.all([purchase.sessionId,purchase.orderId].filter((id):id is string=>!!id).map(id=>resultPresentation.mark(accountId,id,'seen')))
      .catch(()=>{consumed.current=false;});
  },[final,presented,foreground,purchase,accountId,token,getToken]);

  const close=()=>{
    if(purchase&&!final)for(const id of [purchase.sessionId,purchase.orderId].filter((id):id is string=>!!id))void resultPresentation.mark(accountId,id,'deferred').catch(()=>undefined);
    router.replace(purchase?'/events/'+purchase.eventId:'/events');
  };
  if(loading||status==='guarding'||scope!==accountId+':'+token+':'+search)return null;
  if(viewer&&user&&tickets[0])return <TicketPreview owner={user.properties.id} initialId={tickets[0].id} event={tickets[0]} tickets={tickets} now={Date.now()} onClose={close}/>;
  const preparing=status==='completed'&&!final,checking=status==='checking';
  const title=final?'checkoutResult.completedTitle':preparing?'checkoutResult.preparingTitle':'checkoutResult.'+status+'Title';
  const hint=final?(user?(tickets.length===1?'checkoutResult.sheetSuccessHint':'checkoutResult.sheetSuccessHintPlural'):'checkoutResult.guestDelivery'):preparing?'checkoutResult.preparingHint':'checkoutResult.'+status+'Hint';
  return <main data-testid="checkout-return" className={styles.page}>
    <ModalFrame open sheet label={t('checkoutResult.paymentEyebrow')} onClose={close} onPresented={()=>setPresented(true)} testId="purchase-success-sheet" className={styles.resultSheet}>
      <h1 className={styles.title} aria-live="polite">{t(title)}</h1>
      <p className={styles.hint}>{t(hint)}</p>
      <div className={styles.indicator}>{final?<PaymentSuccessCheck/>:checking||preparing?<LoaderCircle size={64} className={styles.spinner}/>:<AlertCircle size={64}/>}</div>
      <div className={styles.actions}>
        {final?<button data-testid="checkout-view-tickets" className={styles.primary} onClick={()=>user?setViewer(true):router.push('/register')}><Ticket size={18}/>{t(!user?'auth.createAccount':tickets.length===1?'checkoutResult.viewPurchasedTicket':'checkoutResult.viewPurchasedTickets')}</button>:
          (status==='pending'||status==='unavailable')?<button data-testid="checkout-recheck" className={styles.primary} onClick={()=>setAttempt(value=>value+1)}>{t('feedback.checkAgain')}</button>:<div className={styles.actionSpace}/>}
        {final&&user&&tickets.length===1&&<WalletAction ticket={tickets[0]} />}
        {!checking&&!final&&<a href={user?'/users/me/tickets':'mailto:contact@code-lab.ro'} className={styles.back}>{t(user?'checkoutResult.checkTickets':'checkoutResult.contactSupport')}</a>}
        <button data-testid="checkout-success-dismiss" className={styles.back} onClick={close}>{t('checkoutResult.backToEvent')}</button>
      </div>
    </ModalFrame>
  </main>;
}
