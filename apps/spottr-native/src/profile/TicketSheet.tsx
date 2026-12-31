import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { WalletButton } from "./WalletButton";
import { qrMargin } from "./walletLink";
import { eventDirections } from '@packages/app-core/events/directions';
import { useEvent } from '../data/queries';
import { useTickets } from "../data/useTickets";
import { Platform, StyleSheet, View, useWindowDimensions, type ViewInstance } from 'react-native';
import { BottomSheetFlatList, type BottomSheetFlatListMethods, type BottomSheetScrollViewMethods } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, ReduceMotion, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { ArrowLeft, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock3, Download, MapPin, X, Zap } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import QRCode from 'react-native-qrcode-svg';
import { accessHours } from '@packages/app-core/events/accessSchedule';
import { canOfferTransfer } from '@packages/app-core/outings/model';
import { hasTicketCode, offsetToRevealTicket, reconcileWalletTickets, rememberWalletTicket, walletDate, walletDisplayCode, walletStatus, walletStatusLabel, type TicketViewerMode } from '@packages/app-core/tickets/wallet';
import { formatTicketDate } from '@packages/app-core/tickets/design';
import { AppSheet } from '../ui/AppSheet';
import { AppSheetScrollView } from '../ui/AppSheetScrollView';
import { useSheetScrollEvents } from '../ui/useSheetScrollEvents';
import { GlassPressable } from '../ui/GlassPressable';
import { GlassSurface, supportsLiquidGlass } from '../ui/GlassSurface';
import { MotionPressable as Pressable } from '../ui/MotionPressable';
import { ActionButton } from '../ui/ActionButton';
import { Text } from '../ui/Text';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
import { useReducedTransparencyPreference } from '../ui/useReducedTransparencyPreference';
import { Wordmark } from '../ui/Logo';
import { colors } from '../ui/theme';
import { useOpenLink } from '../ui/common';
import { useAuth } from '../auth/AuthProvider';
import { usePreferences } from '../usePreferences';
import { useEventClock } from '../data/useEventClock';
import type { UserTicket } from '../data/tickets';
import { initialGroupTicket } from './ticketGroups';
import { useTicketBrightness } from './useTicketBrightness';
import { exportTicket } from './exportTicket';

export { ticketStatus, type UserTicket } from '../data/tickets';

const PickerScrollActive=createContext(false);
function usePickerScrollFocus(register:React.EffectCallback){
  const active=useContext(PickerScrollActive);
  // Keep the picker mounted, but never let its hidden offset drive the QR pan.
  useEffect(()=>active?register():undefined,[active,register]);
}

export function TicketSheet({tickets,initialId,onClose,preferUnused=true,initialMode='qr',event}: {
  tickets: UserTicket[]; initialId: string; onClose: () => void; preferUnused?: boolean;
  initialMode?: TicketViewerMode; event?: Pick<UserTicket,'eventId'|'eventTitle'|'startTime'>;
}) {
  const { user, controller } = useAuth('account');
  const navigation=useNavigation<any>(), safe=useSafeAreaInsets(),{width,height}=useWindowDimensions();
  const {copy,language}=usePreferences('copy'),link=useOpenLink(),now=useEventClock();
  const [context]=useState(()=>event ?? tickets.find(ticket=>ticket.id===initialId) ?? tickets[0]);
  const [id,setId]=useState(()=>initialGroupTicket(tickets.filter(row=>row.eventId===context?.eventId),initialId,preferUnused));
  const order=useRef<string[]>([]);
  const rows=reconcileWalletTickets(order.current,tickets,context?.eventId??'');
  useLayoutEffect(()=>{order.current=rows.map(ticket=>ticket.id);},[rows]);
  const [mode,setMode]=useState(initialMode),[hasQrView,setHasQrView]=useState(initialMode==='qr'),[visitedPicker,setVisitedPicker]=useState(initialMode==='picker');
  const [closing,setClosing]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const index=rows.findIndex(ticket=>ticket.id===id),ticket=index<0?undefined:rows[index];
  const {offline,savedAt}=useTickets(false);
  const allowDirections = !!ticket && !offline && ticket.locationName !== 'Locație în curs de confirmare';
  const eventQuery = useEvent(ticket?.eventId ?? '', allowDirections);
  const directions = allowDirections && !eventQuery.isFetching && !eventQuery.isError
    ? eventDirections(eventQuery.data, now) : undefined;
  const locationName = eventQuery.data?.locationDisputed ? eventQuery.data.locationName : ticket?.locationName;
  const transferTicket=ticket&&canOfferTransfer(ticket)&&!ticket.transferBlocked?ticket:null;
  const compact=height<710;
  const code=!!ticket&&hasTicketCode(ticket),brightness=useTicketBrightness(mode==='qr'&&code&&!closing);
  const reduceTransparency=useReducedTransparencyPreference();
  const glass=supportsLiquidGlass&&!reduceTransparency;
  const status=ticket?walletStatus(ticket,now):'unavailable';
  const ticketHint=status==='active'?'ticketPdf.validationHint':status==='used'?'tickets.alreadyUsed':status==='expired'?'tickets.eventEnded':null;
  const qrSize=Math.max(144,Math.min(244,width-92,Math.max(186,Math.round(height*.26))));
  const qr=useRef<{toDataURL:(callback:(value:string)=>void)=>void}|null>(null);
  const alive=useRef(true),pending=useRef(false),latest=useRef<UserTicket|undefined>(ticket);
  latest.current=ticket;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const selectorBack=useRef<ViewInstance>(null),pickerTrigger=useRef<ViewInstance>(null);
  const focusOnMode=useRef(false);
  useEffect(()=>{
    if(Platform.OS!=='web'||!focusOnMode.current)return;
    focusOnMode.current=false;
    const frame=requestAnimationFrame(()=>{
      const focusTarget=mode==='picker'?selectorBack.current:pickerTrigger.current;
      (focusTarget as unknown as HTMLElement|null)?.focus();
    });
    return()=>cancelAnimationFrame(frame);
  },[mode]);
  const choose=(row:UserTicket)=>{
    if(pending.current||closing)return;
    if(user?.id)rememberWalletTicket(user.id,row.eventId,row.id);
    setId(row.id);setFailed(false);
  };
  const move=(direction:number)=>{const next=index>=0?rows[index+direction]:undefined;if(next)choose(next);};
  const openPicker=()=>{setVisitedPicker(true);focusOnMode.current=true;setMode('picker');};
  const enterQr=()=>{setHasQrView(true);focusOnMode.current=true;setMode('qr');};
  const download=async()=>{
    if(!ticket||!code||pending.current)return;
    pending.current=true;setBusy(true);setFailed(false);
    const token=controller.getToken(),capture=qr.current;
    const current=()=>alive.current&&controller.getToken()===token&&latest.current?.id===ticket.id&&latest.current?.validationHash===ticket.validationHash;
    try {
      const data=Platform.OS==='web'?'':await new Promise<string>((resolve,reject)=>{
        if(!capture){reject(new Error('QR not ready'));return;}
        const timeout=setTimeout(()=>reject(new Error('QR export timed out')),5000);
        capture.toDataURL(value=>{clearTimeout(timeout);resolve('data:image/png;base64,'+value);});
      });
      if(current())await exportTicket(ticket,data,copy,language,current);
    }catch{if(current())setFailed(true);}
    finally{pending.current=false;if(alive.current)setBusy(false);}
  };
  const showPicker=mode==='picker',date=walletDate(context?.startTime??'',language);
  const close=()=>setClosing(true);
  const transfer=transferTicket&&<ActionButton testID="ticket-transfer" tone={glass?'ghost':'secondary'}
    title={copy('outings.transferTitle')} disabled={busy}
    onPress={()=>{onClose();navigation.navigate('TicketTransfers',{ticketId:transferTicket.id});}}/>;
  return <AppSheet open closing={closing} onClose={onClose} onRequestClose={close}
    horizontalContent closeFromHandle={false} height={.94} label={copy('wallet.closeViewer')} testID="ticket-preview">
    <View style={[s.viewer,{paddingBottom:Math.max(safe.bottom,12)}]}>
      <View style={s.header}>
        {showPicker&&hasQrView&&<GlassPressable ref={selectorBack} testID="ticket-picker-back" accessibilityRole="button" accessibilityLabel={copy('wallet.backToTicket')} style={s.circle} onPress={enterQr}><ArrowLeft size={20} color={colors.text}/></GlassPressable>}
        {!showPicker&&code?<View style={s.intro}>
          <Text style={s.eyebrow}>{copy('tickets.yourEntrance').toUpperCase()}</Text>
          <Text accessibilityRole="header" style={s.entranceTitle}>{copy('tickets.showAtDoor')}</Text>
        </View>:<Text accessibilityRole="header" style={s.heading}>{copy(showPicker?'tickets.chooseTicket':'wallet.viewerTitle')}</Text>}
        <GlassPressable testID="ticket-viewer-close" accessibilityRole="button" accessibilityLabel={copy('wallet.closeViewer')} style={s.circle} onPress={close}><X size={20} color={colors.text}/></GlassPressable>
      </View>
      <View style={s.body}>
        {visitedPicker&&<View pointerEvents={showPicker?'auto':'none'} accessibilityElementsHidden={!showPicker}
          importantForAccessibility={showPicker?'auto':'no-hide-descendants'} aria-hidden={!showPicker}
          style={[StyleSheet.absoluteFill,!showPicker&&{opacity:0}]}>
          <PickerScrollActive.Provider value={showPicker}><Picker visible={showPicker} initialAnimation={hasQrView} tickets={rows} id={id} title={context?.eventTitle}
            date={[[date.heading,date.year].filter(Boolean).join(' '),date.clock].filter(Boolean).join(' · ')} now={now}
            onSelect={row=>{choose(row);enterQr();}}/></PickerScrollActive.Provider>
        </View>}
        {!showPicker&&<>
          {rows.length>1&&index>=0&&<View testID="ticket-paging" style={s.paging}>
            <GlassPressable testID="ticket-previous" style={[s.circle,index<=0&&s.disabled]} accessibilityRole="button" accessibilityLabel={copy('tickets.previousTicket')} disabled={index<=0||busy} onPress={()=>move(-1)}><ChevronLeft size={19} color={colors.text}/></GlassPressable>
            <Pressable ref={pickerTrigger} testID="ticket-picker-toggle" accessibilityRole="button" accessibilityLabel={copy('tickets.chooseTicket')} disabled={busy} onPress={openPicker} style={s.pickerTrigger}>
              <Text style={s.pagerText}>{copy('tickets.ticketPosition',{current:index+1,total:rows.length})}</Text><ChevronDown size={15} color={colors.muted}/>
            </Pressable>
            <GlassPressable testID="ticket-next" style={[s.circle,index>=rows.length-1&&s.disabled]} accessibilityRole="button" accessibilityLabel={copy('tickets.nextTicket')} disabled={index>=rows.length-1||busy} onPress={()=>move(1)}><ChevronRight size={19} color={colors.text}/></GlassPressable>
          </View>}
            {ticket?<TicketPassGesture enabled={rows.length>1&&!busy&&!closing} onMove={move}>
                <View testID="ticket-pass" style={[s.pass,glass&&s.glassPass]}>
                  {glass&&<GlassSurface pointerEvents="none" interactive={false} tintColor="#25171e99" style={s.glassLayer}/>}
                  {!!ticket.bannerUrl && <View pointerEvents="none" style={s.hero}>
                    <Image source={{uri:ticket.bannerUrl}} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={ticket.eventId}/>
                    <LinearGradient style={StyleSheet.absoluteFill} colors={["#140f1240","#140f12"]}/>
                  </View>}
                  <View style={s.brand}>
                    <Wordmark width={104}/>
                    <View style={[s.passStatus,status==='active'&&s.validBadge]}>
                    {status==='active'?<CheckCircle2 size={13} color={colors.success}/>:<Clock3 size={13} color={colors.muted}/>}
                      <TicketStatus ticket={ticket} now={now} testID="ticket-admission-status"/>
                    </View>
                  </View>
                  <Text style={[s.passType,!!ticket.bannerUrl&&!compact&&{marginTop:30}]}>{ticket.ticketTypeName.toUpperCase()}</Text>
                  <Text style={s.passTitle} numberOfLines={3}>{ticket.eventTitle.toUpperCase()}</Text>
                  <Text style={s.passDate}>{formatTicketDate(ticket.startTime,copy('date.unknown'))}</Text>
                  {!!ticket.accessStartsAt && !!ticket.accessEndsAt &&
                    <Text style={s.passDate}>{copy("studioFlow.editor.program")} · {accessHours(ticket,language)}</Text>}
                  <View pointerEvents="none" style={s.tear}><View style={s.perforation}/><View style={[s.notch,{left:-9}]}/><View style={[s.notch,{right:-9}]}/></View>
                  {code?<View style={s.codeSection}>
                    <Text style={s.codeLabel}>{status==='active' && ticket.manualCode ? copy('ticketPdf.ticketCode').toUpperCase() : language==='ro' ? 'REFERINȚĂ BILET' : 'TICKET REFERENCE'}</Text>
                    <View testID="ticket-qr" style={s.qr}><QRCode key={ticket.validationHash} value={ticket.validationHash} ecl="M" size={qrSize} quietZone={qrMargin(qrSize)} getRef={value=>{qr.current=value;}}/></View>
                    <Text testID="ticket-code" selectable style={[s.codeValue, status === 'active' && !!ticket.manualCode && { fontSize: 16, letterSpacing: 1 }]}>{walletDisplayCode(ticket, status)}</Text>
                  </View>:
                    <Text style={s.muted}>{copy('wallet.unavailableHint')}</Text>}
                  {directions ? <Pressable accessibilityRole="link" style={s.location} onPress={()=>void link.open(directions)}>
                    <MapPin size={14} color={colors.accent}/><Text style={s.meta}>{locationName}</Text>
                  </Pressable> : <View style={s.location}><Text style={s.meta}>{locationName}</Text></View>}
                  {offline ? <Text style={s.validationHint}>
                    {(language==="ro"?"Ultima stare salvată":"Last known status")+(savedAt?" · "+new Date(savedAt).toLocaleString(language==="ro"?"ro-RO":"en-GB"):"")}
                  </Text> : ticketHint&&<Text style={s.validationHint}>{copy(ticketHint)}</Text>}
                </View>
            </TicketPassGesture>:
            <View style={[s.stage,s.empty]}><Text accessibilityRole="header" style={s.title}>{copy('wallet.unavailable')}</Text><Text style={s.muted}>{copy('wallet.unavailableHint')}</Text>
              {rows.length>0&&<ActionButton tone="secondary" title={copy('tickets.chooseTicket')} onPress={openPicker}/>}
            </View>}
          {(code||transfer||failed||link.error)&&<View style={s.bottom}>
            {brightness&&<View style={s.hint} testID="ticket-brightness-hint"><Zap size={13} color={colors.accent}/><Text style={s.muted}>{copy('tickets.autoBrightness')}</Text></View>}
            {(failed||link.error)&&<Text accessibilityRole="alert" style={s.error}>{copy('feedback.actionFailed')}</Text>}
            {ticket && status==="active" && !offline && !closing &&
              <WalletButton key={ticket.id} ticket={ticket}/>}
            {ticket?.transferBlocked && status==="active" && <Text style={s.muted}>
              {language==="ro"?"Transferul este oprit după pregătirea listei de acces offline.":"Transfer is disabled after the offline entry list is prepared."}
            </Text>}
            <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
            {transfer&&<View style={{flex:1}}>{glass?<GlassSurface style={s.transferSurface}>{transfer}</GlassSurface>:transfer}</View>}
            {code&&<View style={{flex:1}}><ActionButton testID="ticket-download" tone="primary" icon={busy?undefined:<Download size={16}/>}
              title={copy('ticketPdf.downloadPdf')} busy={busy} onPress={()=>void download()}/></View>}
            </View>
          </View>}
        </>}
      </View>
    </View>
  </AppSheet>;
}

function TicketPassGesture({enabled,onMove,children}:React.PropsWithChildren<{enabled:boolean;onMove:(direction:number)=>void}>){
  const stage=useRef<ViewInstance>(null),latest=useRef({enabled,onMove});
  const [available,setAvailable]=useState(0),[naturalHeight,setNaturalHeight]=useState(0);
  latest.current={enabled,onMove};
  useEffect(()=>{
    if(Platform.OS!=='web')return;
    const node=stage.current as unknown as HTMLElement|null;
    if(!node)return;
    let start:{x:number;y:number;id:number}|null=null;
    const down=(event:PointerEvent)=>{
      if(event.isPrimary&&event.button===0&&latest.current.enabled)start={x:event.clientX,y:event.clientY,id:event.pointerId};
    };
    const move=(event:PointerEvent)=>{
      if(start?.id===event.pointerId&&Math.abs(event.clientY-start.y)>12&&Math.abs(event.clientY-start.y)>Math.abs(event.clientX-start.x))start=null;
    };
    const cancel=()=>{start=null;};
    const up=(event:PointerEvent)=>{
      const from=start;start=null;
      if(!from||from.id!==event.pointerId||!latest.current.enabled)return;
      const x=event.clientX-from.x,y=event.clientY-from.y;
      if(Math.abs(x)>=45&&Math.abs(x)>2*Math.abs(y))latest.current.onMove(x<0?1:-1);
    };
    // Let the sheet own the vertical gesture on web while observing horizontal swipes.
    node.style.touchAction='pinch-zoom';
    node.addEventListener('pointerdown',down,true);
    window.addEventListener('pointermove',move,true);
    window.addEventListener('pointerup',up,true);
    window.addEventListener('pointercancel',cancel,true);
    return()=>{
      node.removeEventListener('pointerdown',down,true);
      window.removeEventListener('pointermove',move,true);
      window.removeEventListener('pointerup',up,true);
      window.removeEventListener('pointercancel',cancel,true);
    };
  },[]);
  const swipe=Gesture.Pan().enabled(enabled).maxPointers(1)
    .activeOffsetX([-20,20]).failOffsetY([-12,12]).onEnd(({translationX})=>{
      if(Math.abs(translationX)>=45)runOnJS(onMove)(translationX<0?1:-1);
    });
  const ready=available>0&&naturalHeight>0;
  const scale=ready?Math.min(1,Math.max(1,available-2)/naturalHeight):1;
  const content=<View ref={stage} collapsable={false} testID="ticket-fit-area" style={s.stage}
    onLayout={({nativeEvent})=>setAvailable(nativeEvent.layout.height)}>
    <View collapsable={false} style={[s.stagePass,{opacity:ready?1:0,transform:[{scale}]}]}
      onLayout={({nativeEvent})=>setNaturalHeight(nativeEvent.layout.height)}>{children}</View>
  </View>;
  return Platform.OS==='web'?content:<GestureDetector gesture={swipe} touchAction="pan-y">{content}</GestureDetector>;
}

function TicketStatus({ticket,now,testID}:{ticket:UserTicket;now:number;testID?:string}) {
  const {copy}=usePreferences('copy'),status=walletStatus(ticket,now);
  return <Text testID={testID} accessibilityLiveRegion={testID?'polite':undefined} style={[s.muted,status==='active'&&{color:colors.success}]}>{copy(walletStatusLabel(status))}</Text>;
}

function Picker({visible,initialAnimation,tickets,id,title,date,now,onSelect}:{
  visible:boolean;initialAnimation:boolean;tickets:UserTicket[];id:string;title?:string;date:string;now:number;onSelect:(row:UserTicket)=>void;
}) {
  const {copy}=usePreferences('copy'), list=useRef<BottomSheetScrollViewMethods>(null);
  const reduced=useReducedMotionPreference(),reentry=useSharedValue(1);
  const entrance=useAnimatedStyle(()=>({opacity:reentry.value,transform:[{translateX:12*(1-reentry.value)}]}));
  // Keep the scroll owner stable even if a refresh crosses this threshold.
  const [virtualized]=useState(()=>tickets.length>40);
  const frames=useRef(new Map<string,{y:number;height:number}>()), offset=useRef(0), viewport=useRef(0);
  const reveal=useRef<string|null>(null);
  const revealSelected=()=>{
    if(!visible||!reveal.current||viewport.current<=0)return;
    const frame=frames.current.get(reveal.current);
    if(!frame)return;
    reveal.current=null;
    const next=offsetToRevealTicket(offset.current,viewport.current,frame.y,frame.height);
    if(Math.abs(offset.current-next)>1){list.current?.scrollTo({y:next,animated:false});offset.current=next;}
  };
  // Only the transition into Choose ticket can request a reveal. Layout
  // callbacks complete that request once; polling and scrolling never rearm it.
  useLayoutEffect(()=>{
    reveal.current=visible&&id&&!virtualized?id:null;
    revealSelected();
    return()=>{reveal.current=null;};
    // The currently selected ID is sampled on entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[visible]);
  useLayoutEffect(()=>{
    reentry.value=!visible||reduced||!initialAnimation?1:0;
    if(visible&&!reduced&&initialAnimation)reentry.value=withTiming(1,{duration:190,easing:Easing.out(Easing.cubic),reduceMotion:ReduceMotion.System});
  },[visible,reduced,initialAnimation,reentry]);
  return <Animated.View testID="ticket-picker" style={[s.picker,entrance]}>
    <View style={s.context}><Text style={s.title}>{title}</Text>
      <Text style={s.muted}>{[date,copy('userProfile.ticketCount',{count:tickets.length})].filter(Boolean).join(' · ')}</Text></View>
    {virtualized?<LargePickerList visible={visible} tickets={tickets} id={id} now={now} onSelect={onSelect}/>:
    <AppSheetScrollView ref={list} testID="ticket-picker-scroll" style={s.scroll} focusHook={usePickerScrollFocus}
      maintainVisibleContentPosition={Platform.OS==='web'?undefined:{minIndexForVisible:0}}
      onLayout={({nativeEvent})=>{viewport.current=nativeEvent.layout.height;revealSelected();}}
      onScroll={({nativeEvent})=>{offset.current=nativeEvent.contentOffset.y;}}
      onScrollBeginDrag={()=>{reveal.current=null;}} contentContainerStyle={{paddingBottom:8}}>
      {!tickets.length&&<Text style={[s.muted,{padding:18}]}>{copy('wallet.unavailableHint')}</Text>}
      {tickets.map((ticket,index)=><PickerRow key={ticket.id} ticket={ticket} index={index} selected={id===ticket.id} now={now} onSelect={onSelect}
        onLayout={({nativeEvent})=>{frames.current.set(ticket.id,nativeEvent.layout);revealSelected();}}/>)}
    </AppSheetScrollView>}
  </Animated.View>;
}

function LargePickerList({visible,tickets,id,now,onSelect}:{visible:boolean;tickets:UserTicket[];id:string;now:number;onSelect:(ticket:UserTicket)=>void}) {
  const list=useRef<BottomSheetFlatListMethods>(null),viewable=useRef(new Set<string>()),requested=useRef<string|null>(null);
  const onViewableItemsChanged=useRef(({viewableItems}:{viewableItems:Array<{item:UserTicket}>})=>{
    viewable.current=new Set(viewableItems.map(token=>token.item.id));
  }).current;
  useLayoutEffect(()=>{
    if(!visible||viewable.current.has(id))return;
    const index=tickets.findIndex(row=>row.id===id);
    if(index<0)return;
    requested.current=id;
    const frame=requestAnimationFrame(()=>{
      if(requested.current!==id)return;
      list.current?.scrollToIndex({index,animated:false,viewPosition:.5});
      requested.current=null;
    });
    return()=>{cancelAnimationFrame(frame);requested.current=null;};
    // Sample the selection on entry; updates to visible rows do not recenter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[visible]);
  return <BottomSheetFlatList ref={list} testID="ticket-picker-scroll" data={tickets} keyExtractor={row=>row.id} style={s.scroll}
    focusHook={usePickerScrollFocus} scrollEventsHandlersHook={useSheetScrollEvents} bounces={false}
    {...(Platform.OS==='web'?{dataSet:{spottrSheetScroll:'true'}}:{})}
    initialNumToRender={10} maxToRenderPerBatch={6} windowSize={3} onViewableItemsChanged={onViewableItemsChanged}
    maintainVisibleContentPosition={Platform.OS==='web'?undefined:{minIndexForVisible:0}}
    onScrollBeginDrag={()=>{requested.current=null;}}
    onScrollToIndexFailed={({index,averageItemLength})=>{if(requested.current)list.current?.scrollToOffset({offset:Math.max(0,(index-2)*(averageItemLength||60)),animated:false});}}
    renderItem={({item,index})=><PickerRow ticket={item} index={index} selected={id===item.id} now={now} onSelect={onSelect}/>}/>;
}

function PickerRow({ticket,index,selected,now,onSelect,onLayout}:{
  ticket:UserTicket;index:number;selected:boolean;now:number;onSelect:(row:UserTicket)=>void;onLayout?:React.ComponentProps<typeof View>['onLayout'];
}) {
  const {copy}=usePreferences('copy');
  return <Pressable static testID={'ticket-picker-'+ticket.id}
    accessibilityRole="button" accessibilityState={{selected}} onLayout={onLayout}
    accessibilityLabel={copy('tickets.ticketNumber',{count:index+1})+' · '+ticket.ticketTypeName+' · '+copy(walletStatusLabel(walletStatus(ticket,now)))}
    style={[s.row,selected&&s.selected]} onPress={()=>onSelect(ticket)}>
    <Text style={s.number}>{String(index+1).padStart(2,'0')}</Text>
    <View style={s.rowLabel}><Text style={s.type}>{ticket.ticketTypeName}</Text><TicketStatus ticket={ticket} now={now}/></View>
    {selected&&<Check size={19} color={colors.accent}/>}
  </Pressable>;
}

const s=StyleSheet.create({
  viewer:{flex:1,minHeight:0,alignSelf:'center',width:'100%',maxWidth:500,paddingHorizontal:18},
  header:{flexDirection:'row',alignItems:'center',gap:12,paddingBottom:8,minHeight:52},
  heading:{flex:1,minWidth:0,fontSize:23,fontWeight:'700',color:colors.text},
  intro:{flex:1,minWidth:0,gap:3},
  eyebrow:{color:colors.accent,fontSize:10,fontWeight:'700',letterSpacing:1.8},
  entranceTitle:{color:colors.text,fontSize:28,lineHeight:32,fontWeight:'800',letterSpacing:-1.1},
  circle:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:'#171719'},
  disabled:{opacity:.35},
  body:{flex:1,minHeight:0},scroll:{flex:1,minHeight:0},picker:{flex:1,minHeight:0},
  context:{paddingHorizontal:6,paddingTop:6,paddingBottom:12,gap:5,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:'#ffffff1f'},
  title:{fontSize:21,fontWeight:'700',color:colors.text},meta:{color:colors.muted,fontSize:13,flexShrink:1},
  muted:{color:colors.muted,fontSize:12,lineHeight:17},type:{fontSize:14,lineHeight:20,fontWeight:'600',color:colors.text},
  row:{flexDirection:'row',alignItems:'center',minHeight:60,paddingVertical:9,paddingHorizontal:9,gap:12},
  number:{width:28,color:colors.muted,fontSize:12,fontVariant:['tabular-nums']},rowLabel:{flex:1,minWidth:0,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:'#ffffff18',paddingBottom:6},
  selected:{backgroundColor:'#ffffff0a',borderRadius:13},
  paging:{flexDirection:'row',gap:8,alignItems:'center',justifyContent:'space-between',paddingVertical:4},
  pickerTrigger:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8,flexShrink:1,paddingHorizontal:4},
  pagerText:{color:colors.text,fontSize:14,fontWeight:'600',flexShrink:1,textAlign:'center',fontVariant:['tabular-nums']},
  stage:{flex:1,minHeight:0,overflow:'hidden',alignItems:'center',justifyContent:'center'},
  stagePass:{width:'100%',maxWidth:420,flexShrink:0},
  pass:{width:'100%',maxWidth:420,padding:18,borderRadius:26,borderCurve:'continuous',overflow:'hidden',backgroundColor:'#140f12',borderColor:'transparent'},
  glassPass:{borderColor:'transparent'},
  glassLayer:{...StyleSheet.absoluteFill,borderRadius:26,borderCurve:'continuous'},
  hero:{position:"absolute",top:0,left:0,right:0,height:136},
  brand:{flexDirection:"row",gap:12,alignItems:"center",justifyContent:"space-between"},
  passStatus:{alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:9,paddingVertical:5,flexShrink:1,borderRadius:99,backgroundColor:'#140f12ee'},
  validBadge:{backgroundColor:'#0a3029ee'},
  passType:{marginTop:10,color:colors.accent,fontSize:10,fontWeight:'700',letterSpacing:1.2},
  passTitle:{marginTop:4,color:colors.text,fontSize:24,lineHeight:27,fontWeight:'800',letterSpacing:-.6},
  passDate:{marginTop:6,color:'#bab4b7',fontSize:12},
  tear:{marginHorizontal:-18,marginVertical:12},
  perforation:{borderTopWidth:1,borderStyle:'dashed',borderColor:'#68434f',marginHorizontal:10},
  notch:{width:18,height:18,borderRadius:9,backgroundColor:colors.profilePanel,position:'absolute',top:-9},
  codeSection:{alignItems:'center',gap:9},
  codeLabel:{color:'#d8d1d4',fontSize:10,fontWeight:'700',letterSpacing:1.6,textAlign:'center'},
  codeValue:{color:colors.text,fontSize:10,lineHeight:19,fontWeight:'600',textAlign:'center',maxWidth:'100%'},
  qr:{backgroundColor:'white',padding:6,alignSelf:'center',borderRadius:18,overflow:'hidden'},
  location:{minHeight:34,marginTop:8,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6},
  validationHint:{color:'#a9a0a5',fontSize:10,lineHeight:15,textAlign:'center'},
  hint:{flexDirection:'row',gap:6,alignItems:'center',justifyContent:'center'},error:{color:colors.danger,fontSize:13},
  empty:{paddingHorizontal:22,gap:12},
  bottom:{paddingTop:4,gap:6,flexShrink:0,width:'100%',maxWidth:420,alignSelf:'center'},
  transferSurface:{width:'100%',borderRadius:999,borderCurve:'continuous'},
});
