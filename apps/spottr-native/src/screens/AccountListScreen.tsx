import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View, type FlatListInstance } from 'react-native';
import { MotionPressable as Pressable } from '../ui/MotionPressable';
import { Copy, ExternalLink, Receipt } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { AccountHeader } from '../profile/AccountHeader';
import { SavedEventRows, profilePanel } from '../profile/SavedEventRows';
import { StackActions, useIsFocused, useNavigation, type CompositeNavigationProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { usePageInsets } from '../ui/usePageInsets';
import { accountApi, useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../usePreferences';
import { useTickets } from '../data/useTickets';
import { useOrders } from '../data/useOrders';
import { isInvoiceOrder, invoiceStatusKey, orderStatusKey, orderTotalBani, rescheduledDate } from '@packages/app-core/checkout/orderHistory';
import { TicketListViewport } from '../profile/TicketListViewport';
import { useWalletLists } from '../profile/useWalletLists';
import { GlassSegmentedControl } from '../ui/GlassSegmentedControl';
import { TicketSheet } from '../profile/TicketSheet';
import { useWalletPresentation } from '../profile/useWalletPresentation';
import { ticketStatus, type UserTicket } from '../data/tickets';
import { Feedback, Loading, useOpenLink } from '../ui/common';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { formatDate } from '../data/events';
import type { RootParamList, ProfileParamList } from '../navigation/types';
import { formatRon } from '@packages/app-core/events/serviceFee';

export function SavedEventsScreen() {
  const { saved, savedLoading, savedError, retrySaved, actionError, copy } = usePreferences();
  return <AccountPage id="saved-events-page" title={copy('userProfile.savedEvents')}>
    {actionError&&<Feedback compact title={copy('feedback.actionFailed')}/>}
    {savedLoading?<Loading/>:savedError?<Feedback title={copy('feedback.loadFailed')} retry={retrySaved}/>:saved.length?<SavedEventRows events={saved}/>:<Text style={[muted,{padding:24,textAlign:'center'}]}>{copy('userProfile.noSavedEvents')}</Text>}
  </AccountPage>;
}
export function TicketsScreen() {
  const focused = useIsFocused(), { user } = useAuth('account'), { copy } = usePreferences();
  const navigation = useNavigation<NativeStackNavigationProp<RootParamList>>();
  const [tab, setTab] = useState<'active' | 'history'>('active');
  const wallet = useWalletPresentation(user?.id);
  const tickets = useTickets(focused, !!wallet.presented);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (focused) setNow(Date.now()); const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer); }, [focused]);
  useEffect(() => { setTab('active'); }, [user?.id]);
  const all = tickets.data ?? [];
  const openTicket = (ticket:UserTicket)=>wallet.open({eventId:ticket.eventId,tickets:all.filter(item=>item.eventId===ticket.eventId)},'qr',ticket);
  const explore = useCallback(() => navigation.navigate('Tabs', { screen: 'Home' }), [navigation]);
  const { activeNodes, historyNodes, activeCount } = useWalletLists({
    all, now, owner: user?.id, pending: tickets.isPending, error: tickets.isError,
    retry: tickets.refetch, onOpen: openTicket, onOpenGroup: wallet.open, onExplore: explore,
  });
  return <><AccountPage id="tickets-page" title={copy('tickets.title')}
    subtitle={tickets.isPending ? copy('common.loading') : tickets.isError ? '' : copy('tickets.count', { count: all.length })}
    pane={tab} historyContent={historyNodes}
    stickyControls={<GlassSegmentedControl testID="tickets-switch" role="tab" value={tab} onChange={setTab}
      options={(['active', 'history'] as const).map(value => ({ value, testID: 'tickets-tab-' + value,
        label: copy('tickets.' + value) + (tickets.isPending||tickets.isError?'':' (' + (value === 'active' ? activeCount : all.length - activeCount) + ')') }))}/> }>
    {activeNodes}
  </AccountPage>{wallet.presented && <TicketSheet key={wallet.presented.owner+':'+wallet.presented.event.eventId} initialId={wallet.presented.id} initialMode={wallet.presented.mode}
    event={wallet.presented.event} preferUnused={false} tickets={all.filter(item => item.eventId === wallet.presented!.event.eventId)} onClose={wallet.close} />}</>;
}

export function OrdersScreen({route}: {route?: {params?: {orderId?: string}}}) {
  const { copy, language } = usePreferences(), link = useOpenLink();
  const orderId = route?.params?.orderId;
  const query = useOrders(), orders = (query.data ?? []).filter(order=>!orderId||order.id===orderId);
  const [copied,setCopied]=useState<string>(),[copyFailed,setCopyFailed]=useState<string>();
  const copyID=async(id:string)=>{
    setCopied(undefined);setCopyFailed(undefined);
    try {if(await Clipboard.setStringAsync(id))setCopied(id);else setCopyFailed(id);}
    catch{setCopyFailed(id);}
  };
  return <AccountPage id="invoices-page" title={copy('orders.title')} subtitle={orderId?undefined:copy('orders.history')}>
    {query.isError&&<Feedback compact title={copy('feedback.loadFailed')} retry={()=>void query.refetch()}/>}
    {query.isPending?<Loading/>:orderId&&!orders.length?!query.isError&&<Feedback compact title={copy('groups.orderUnavailable')} retry={()=>void query.refetch()}/>:!orders.length?!query.isError&&<View style={{padding:24,gap:8,alignItems:'center'}}><Receipt size={22} color={colors.muted}/><Text style={title}>{copy('orders.transactionsEmpty')}</Text><Text style={[muted,{textAlign:'center'}]}>{copy('orders.transactionsEmptyHint')}</Text></View>:<View style={profilePanel}>{orders.map((order,index)=>{
      const hasInvoice=isInvoiceOrder(order), refunded=order.status==='refunded'||order.refundedAmountBani>0;
      const chargeStatus=orderStatusKey(order.status, order.stripeRefundStatus);
      return <React.Fragment key={order.id}>
        {index>0&&<View style={listStyles.rule}/>}
        <View testID={'invoice-'+order.id} style={listStyles.order}>
          <View style={listStyles.orderHead}>
            <View style={listStyles.tile}><Receipt size={17} color={colors.accent}/></View>
            <View style={listStyles.orderCopy}>
              <Text style={title}>{order.eventTitle}</Text>
              <Text style={muted}>{formatDate(order.createdAt,language)}</Text>
            </View>
            <View style={listStyles.total}>
              <Text style={[title,{textAlign:'right'}]}>{formatRon(orderTotalBani(order)/100)}</Text>
              <Text style={[muted,{textAlign:'right'}]}>{copy(chargeStatus)}</Text>
            </View>
          </View>
          <View style={listStyles.orderMeta}>
              {order.rescheduleRefund && <RescheduleRequest key={order.id+order.startTime} id={order.id} startTime={order.startTime} requested={order.rescheduleRefund === 'requested'} reload={async()=> (await query.refetch()).isSuccess}/>}
              {order.ticketRecipients?.map((recipient,i)=><Text key={i} style={muted}>{copy('outings.v2.'+(recipient.status==='self'?'self':recipient.status==='pending'?'pendingTicket':recipient.status==='accepted'?'acceptedTicket':recipient.status==='processing'?'processing':'returnedTicket'),{name:recipient.name})}</Text>)}
              {order.refundedAmountBani>0&&<Text style={muted}>{copy('orders.refundedAmount',{amount:formatRon(order.refundedAmountBani/100)})}</Text>}
              {hasInvoice&&(order.invoiceDocumentUrl?
                <DocumentAction label={[copy('profileWallet.invoice'),order.invoiceSeries,order.invoiceNumber].filter(Boolean).join(' ')} onPress={()=>void link.open(order.invoiceDocumentUrl!)}/>:
                <Text style={muted}>{copy('profileWallet.invoice')} · {copy('orders.invoiceStatus.'+invoiceStatusKey(order.invoiceStatus))}</Text>)}
              {hasInvoice&&refunded&&(order.refundInvoiceDocumentUrl?
                <DocumentAction label={[copy('orders.storno'),order.refundInvoiceSeries,order.refundInvoiceNumber].filter(Boolean).join(' ')} onPress={()=>void link.open(order.refundInvoiceDocumentUrl!)}/>:
                <Text style={muted}>{copy('orders.refundInvoiceStatus.'+invoiceStatusKey(order.refundInvoiceStatus))}</Text>)}
          </View>
          <View style={listStyles.orderFoot}>
            <View style={listStyles.orderCopy}>
              <Text style={muted}>{copy('profileWallet.orderId')}</Text>
              <Text testID={'order-reference-'+order.id} selectable style={listStyles.reference}>{order.id}</Text>
            </View>
            <Pressable testID={'order-copy-'+order.id} accessibilityRole="button" accessibilityLabel={copy('profileWallet.copyOrder')} style={listStyles.copyId} onPress={()=>void copyID(order.id)}><Copy size={17} color={colors.muted}/></Pressable>
          </View>
          {(copied===order.id||copyFailed===order.id)&&<Text accessibilityLiveRegion="polite" style={[muted,listStyles.orderMeta]}>{copy(copied===order.id?'profileWallet.orderCopied':'feedback.actionFailed')}</Text>}
        </View>
      </React.Fragment>;
    })}</View>}
    {link.error&&<Feedback compact title={copy('feedback.actionFailed')}/>}
  </AccountPage>;
}

function RescheduleRequest({id,startTime,requested,reload}: {id:string; startTime:string; requested:boolean; reload:()=>Promise<boolean>}) {
  const {copy,language} = usePreferences();
  const [state,setState] = useState<'idle'|'confirm'|'sending'|'sent'|'error'>('idle');
  const lock = useRef(false);
  const sending = state === 'sending';
  async function send() {
    if (lock.current || state !== 'confirm' || requested) return;
    lock.current = true;
    setState('sending');
    try {
      const response = await accountApi<{requested:boolean}>('/users/me/orders/'+encodeURIComponent(id)+'/reschedule-refund', {
        method:'POST', body:{confirmed:true,startTime},
      });
      setState(response.requested ? 'sent' : 'error');
    } catch {
      setState('error');
    } finally {
      lock.current = false;
    }
  }
  return <View style={{marginVertical:8,gap:4}}>
    <Text style={muted}>{copy('orders.moved',{date:rescheduledDate(startTime,language)})}</Text>
    {requested || state === 'sent' ? <Text accessibilityLiveRegion="polite" style={muted}>{copy('orders.requestSent')}</Text> :
      state === 'error' ? <>
        <Text accessibilityLiveRegion="polite" style={muted}>{copy('orders.requestError')}</Text>
        <Pressable accessibilityRole="button" style={listStyles.document} onPress={async()=>{if(await reload()) setState('idle');}}>
          <Text style={{color:colors.accent}}>{copy('orders.refreshOrders')}</Text>
        </Pressable>
      </> :
      state === 'idle' ? <Pressable accessibilityRole="button" style={listStyles.document} onPress={()=>setState('confirm')}>
        <Text style={{color:colors.accent}}>{copy('orders.requestRefund')}</Text>
      </Pressable> : <>
        <Text style={muted}>{copy('orders.confirmRefund')}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:16}}>
          <Pressable accessibilityRole="button" style={listStyles.document} disabled={sending} onPress={()=>void send()}>
            <Text style={{color:colors.accent}}>{copy(sending?'common.loading':'orders.sendRequest')}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" style={listStyles.document} disabled={sending} onPress={()=>setState('idle')}><Text>{copy('common.cancel')}</Text></Pressable>
        </View>
      </>}
  </View>;
}

function DocumentAction({label,onPress}:{label:string;onPress:()=>void}){
  return <Pressable accessibilityRole="link" onPress={onPress} style={listStyles.document}><ExternalLink size={14} color={colors.accent}/><Text style={{color:colors.accent,fontSize:13,flexShrink:1}}>{label}</Text></Pressable>;
}
function AccountPage({ id, title: heading, subtitle, stickyControls, pane = 'active', historyContent, children }: React.PropsWithChildren<{
  id: string; title: string; subtitle?: string; stickyControls?: React.ReactNode; pane?: 'active' | 'history'; historyContent?: React.ReactNode;
}>) {
  const navigation = useNavigation<CompositeNavigationProp<NativeStackNavigationProp<ProfileParamList>,NativeStackNavigationProp<RootParamList>>>(), page = usePageInsets(), { user, ready } = useAuth('account'), { copy } = usePreferences(), focused=useIsFocused();
  const scroll = useRef<FlatListInstance>(null), historyScroll = useRef<FlatListInstance>(null), top = page.top;
  const activeRows = useMemo(() => React.Children.toArray(children), [children]);
  const historyRows = useMemo(() => React.Children.toArray(historyContent), [historyContent]);
  useEffect(() => { if (focused && ready && !user) navigation.navigate('Auth', { returnTab: 'Profile' }); }, [focused,ready,user,navigation]);
  const back = () => {
    // Pop the owning stack, not a parent's tab history.
    if(navigation.getState().index>0) navigation.goBack();
    else if(Platform.OS==='ios') navigation.dispatch(StackActions.replace('Tabs',{screen:'Profile'}));
    else navigation.replace('ProfileHome');
  };
  if (!ready || !user) return <Loading />;
  if (stickyControls) return <View testID={id} style={{ flex: 1, backgroundColor: colors.bg }}>
    <View testID="tickets-sticky-header" style={{width:'100%',maxWidth:640,alignSelf:'center',gap:12,paddingTop:top,paddingBottom:8,backgroundColor:colors.bg}}>
      <AccountHeader title={heading} subtitle={subtitle} onBack={back}/>
      <View style={{paddingHorizontal:page.gutter}}>{stickyControls}</View>
    </View>
    <View style={{flex:1,minHeight:0,overflow:'hidden'}}>
      {(['active', 'history'] as const).map(value => <View key={value} pointerEvents={pane === value ? 'auto' : 'none'}
        accessibilityElementsHidden={pane !== value} importantForAccessibility={pane === value ? 'auto' : 'no-hide-descendants'} aria-hidden={pane !== value}
        style={[StyleSheet.absoluteFill, { opacity: pane === value ? 1 : 0 }, Platform.OS === 'web' && pane !== value && ({ visibility: 'hidden' } as never)]}>
        <TicketListViewport testID={'tickets-' + value + '-list'} rows={value === 'active' ? activeRows : historyRows}
          scrollRef={value === 'active' ? scroll : historyScroll} top={0} bottom={page.bottom+16}/>
      </View>)}
    </View>
  </View>;
  return <View testID={id} style={{flex:1,backgroundColor:colors.bg,paddingTop:top}}>
    <AccountHeader title={heading} subtitle={subtitle} onBack={back}/>
    <ScrollView contentContainerStyle={{width:'100%',maxWidth:760,alignSelf:'center',paddingHorizontal:page.gutter,paddingTop:16,paddingBottom:Math.max(28,page.bottom+16),gap:16}}>
      {children}
    </ScrollView>
  </View>;
}

const title = {color:'white',fontSize:14,fontWeight:'600' as const};
const muted = {color:colors.muted,fontSize:12,lineHeight:18};
const listStyles=StyleSheet.create({
  order:{paddingStart:14,paddingEnd:8,paddingTop:14,paddingBottom:6,gap:4},
  orderHead:{flexDirection:'row',alignItems:'flex-start',gap:10,paddingEnd:6},
  tile:{width:32,height:32,borderRadius:9,backgroundColor:'#121214',alignItems:'center',justifyContent:'center'},
  orderCopy:{flex:1,minWidth:0,gap:3},
  total:{alignItems:'flex-end',maxWidth:'43%',gap:3},
  orderMeta:{marginStart:42},
  orderFoot:{flexDirection:'row',alignItems:'center',marginStart:12,gap:8},
  reference:{color:colors.muted,fontSize:11,lineHeight:16,fontVariant:['tabular-nums']},
  rule:{height:StyleSheet.hairlineWidth,backgroundColor:'#38383a',marginStart:56,marginEnd:14},
  document:{minHeight:40,flexDirection:'row',alignItems:'center',gap:6,alignSelf:'flex-start'},
  copyId:{minHeight:44,width:44,alignItems:'center',justifyContent:'center'},
});
