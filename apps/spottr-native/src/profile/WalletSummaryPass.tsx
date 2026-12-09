import React, { useId, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Mask, Rect, LinearGradient, Stop } from 'react-native-svg';
import { Clock3, MapPin, QrCode, Ticket } from 'lucide-react-native';
import { hasTicketCode, walletDate, walletStatus, type TicketViewerMode } from '@packages/app-core/tickets/wallet';
import { usePreferences } from '../usePreferences';
import { MotionPressable as Pressable } from '../ui/MotionPressable';
import { Text } from '../ui/Text';
import { Wordmark } from '../ui/Logo';
import { colors } from '../ui/theme';
import type { TicketGroup } from './ticketGroups';

export type OpenWalletGroup = (group: TicketGroup, mode: TicketViewerMode) => void;

export const WalletSummaryPass = React.memo(function WalletSummaryPass({group,now,onOpen,testID}:{
  group:TicketGroup; now:number; onOpen:OpenWalletGroup; testID?:string;
}) {
  const {copy,language}=usePreferences('copy'), event=group.tickets[0]!;
  const date=useMemo(()=>walletDate(event.startTime,language),[event.startTime,language]);
  const count=group.tickets.length, ready=group.tickets.filter(ticket=>walletStatus(ticket,now)==='active').length;
  const types=[...new Set(group.tickets.map(ticket=>ticket.ticketTypeName))];
  const [cut,setCut]=useState(0), mask=useId().replace(/[^a-zA-Z0-9_-]/g,'');
  const scope=testID??'tickets-event-'+group.eventId;
  return <View style={s.pass} testID={scope}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={mask+'gradient'} x1="0%" y1="0%" x2="95%" y2="100%"><Stop offset="0" stopColor="#26161e"/><Stop offset=".54" stopColor="#171217"/><Stop offset="1" stopColor="#101012"/></LinearGradient>
          <Mask id={mask} maskType="luminance">
            <Rect width="100%" height="100%" fill="white"/>
            {cut>0&&<><Circle cx="0" cy={cut} r={8} fill="black"/><Circle cx="100%" cy={cut} r={8} fill="black"/></>}
          </Mask>
        </Defs>
        <Rect width="100%" height="100%" fill={'url(#'+mask+'gradient)'} mask={'url(#'+mask+')'}/>
      </Svg>
    </View>
    <View style={s.body}>
      <View style={s.top}><Wordmark width={93}/>
        {ready===count&&<Text style={s.ready}>{copy('wallet.ready')}</Text>}
      </View>
      <View style={s.info}>
        <View style={s.date} accessible accessibilityLabel={[date.day,date.month,date.year].join(' ')}>
          <Text maxFontSizeMultiplier={1.18} style={s.day}>{date.day}</Text>
          <Text style={s.month}>{date.month} <Text style={s.year}>{date.year}</Text></Text>
        </View>
        <View style={s.event}>
          <Text style={s.title}>{event.eventTitle}</Text>
          <View style={s.line}><MapPin size={13} color={colors.accent}/><Text style={s.meta}>{event.locationName}</Text></View>
          <View style={s.line}><Clock3 size={13} color={colors.muted}/><Text style={s.meta}>{date.time}</Text></View>
        </View>
      </View>
      {ready>0&&ready<count&&<Text style={s.ready}>{copy('tickets.readyCount',{count:ready})}</Text>}
    </View>
    <View pointerEvents="none" onLayout={({nativeEvent})=>setCut(nativeEvent.layout.y)} style={s.tear}/>
    <View style={s.footer}>
      <Pressable static testID={scope+'-count'} accessibilityRole="button"
        accessibilityLabel={copy('userProfile.ticketCount',{count})+' · '+event.eventTitle}
        onPress={()=>onOpen(group,count>1?'picker':'qr')} style={({pressed})=>[s.count,pressed&&{opacity:.7}]}>
        <Ticket size={17} color={colors.muted}/>
        <View style={{flex:1,minWidth:0}}>
          <Text style={s.countLabel}>{copy('userProfile.ticketCount',{count})}</Text>
          <Text style={s.meta}>{types.length===1?types[0]:copy('wallet.types',{count:types.length})}</Text>
        </View>
      </Pressable>
      <Pressable testID={'tickets-qr-'+group.eventId} accessibilityRole="button" accessibilityLabel={copy(group.tickets.some(hasTicketCode)?'tickets.showQr':'wallet.unavailable')+' · '+event.eventTitle}
        onPress={()=>onOpen(group,'qr')} style={s.action}>
        <QrCode size={16} color={colors.text}/><Text style={s.actionLabel}>{copy(group.tickets.some(hasTicketCode)?'tickets.showQr':'wallet.unavailable')}</Text>
      </Pressable>
    </View>
  </View>;
});

const s=StyleSheet.create({
  pass:{borderRadius:26,borderCurve:'continuous',overflow:'hidden'},
  body:{paddingHorizontal:16,paddingTop:13,paddingBottom:11,gap:9},
  top:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:10},
  ready:{color:colors.success,fontSize:11,fontWeight:'600',flexShrink:1},
  info:{flexDirection:'row',alignItems:'center',gap:14},
  date:{minWidth:72,alignItems:'center',justifyContent:'center',paddingEnd:12,borderEndWidth:StyleSheet.hairlineWidth,borderColor:'#ffffff24'},
  day:{fontSize:52,lineHeight:53,letterSpacing:-2.3,fontVariant:['tabular-nums'],fontWeight:'800',color:colors.text},
  month:{fontSize:10,letterSpacing:.5,fontWeight:'700',color:colors.accent},
  year:{color:colors.muted,fontWeight:'400',letterSpacing:0},
  event:{flex:1,minWidth:0,gap:4},
  title:{fontSize:19,lineHeight:23,fontWeight:'700',color:colors.text,letterSpacing:-.35},
  line:{flexDirection:'row',alignItems:'center',gap:5},
  meta:{fontSize:11,lineHeight:15,flexShrink:1,color:colors.muted},
  tear:{borderTopWidth:1,borderStyle:'dashed',borderColor:'#ffffff26',marginHorizontal:10},
  footer:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:9,paddingHorizontal:14,paddingVertical:7},
  count:{minHeight:44,flexDirection:'row',alignItems:'center',gap:7,flex:1,minWidth:0},
  countLabel:{color:colors.text,fontSize:13,fontWeight:'600'},
  action:{minHeight:44,maxWidth:'44%',paddingHorizontal:12,paddingVertical:7,borderRadius:99,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:5,backgroundColor:colors.accent},
  actionLabel:{fontSize:12,fontWeight:'700',color:colors.text,flexShrink:1,textAlign:'center'},
});
