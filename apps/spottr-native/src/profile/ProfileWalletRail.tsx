import React, { useLayoutEffect, useRef, useState } from 'react';
import { FlatList, Platform, ScrollView, View, type FlatListInstance, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ViewStyle } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { nearestWalletCard, readWalletRailSelection, rememberWalletRailSelection, walletRailGeometry } from '@packages/app-core/tickets/walletRail';
import { usePreferences } from '../usePreferences';
import { MotionPressable } from '../ui/MotionPressable';
import { colors } from '../ui/theme';
import { useReducedMotionPreference } from '../ui/useReducedMotionPreference';
import { WalletSummaryPass, type OpenWalletGroup } from './WalletSummaryPass';
import type { TicketGroup } from './ticketGroups';

const GAP=12;
const Gap=()=> <View style={{width:GAP}}/>;
function railStorage(){
  try{return Platform.OS==='web'?window.sessionStorage:undefined;}catch{return undefined;}
}

export function ProfileWalletRail({groups,now,onOpen,gutter,owner}:{groups:TicketGroup[];now:number;onOpen:OpenWalletGroup;gutter:number;owner:string}) {
  const {copy}=usePreferences('copy'),reduced=useReducedMotionPreference(),list=useRef<FlatListInstance>(null);
  const webList=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const event=useRef<string|undefined>(undefined), [position,setPosition]=useState(0),[width,setWidth]=useState(0);
  const signature=groups.map(group=>group.eventId).join(',');
  const multi=groups.length>1,{cardWidth,stride,offsets}=walletRailGeometry(width,gutter,groups.length,GAP);
  const setIndex=(index:number)=>{
    const clamped=Math.max(0,Math.min(index,groups.length-1));
    const selected=groups[clamped]?.eventId;
    if(selected&&selected!==event.current)rememberWalletRailSelection(owner,selected,railStorage());
    event.current=selected;
    if(Platform.OS==='web')setPosition(clamped);
  };
  const go=(index:number,animated:boolean)=>{
    const offset=offsets[index]??0;
    if(Platform.OS==='web')webList.current?.scrollTo({x:offset,animated});
    else list.current?.scrollToOffset({offset,animated});
  };
  useLayoutEffect(()=>{
    const saved=event.current??readWalletRailSelection(owner,railStorage());
    const next=Math.max(0,groups.findIndex(group=>group.eventId===saved));
    setIndex(next);
    if(width>0&&multi)go(next,false);
    // A data refresh that leaves the event identities/order unchanged must
    // not reposition the current swipe. Width and order are the only inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[signature,width,gutter,owner]);
  const measure=({nativeEvent}:LayoutChangeEvent)=>setWidth(nativeEvent.layout.width);
  const onScroll=({nativeEvent}:NativeSyntheticEvent<NativeScrollEvent>)=>setIndex(nearestWalletCard(nativeEvent.contentOffset.x,offsets));
  const railStyle={flexGrow:0};
  if(!multi)return groups[0]?<WalletSummaryPass group={groups[0]} now={now} onOpen={onOpen} testID="profile-featured-pass"/>:null;
  return <View testID="profile-ticket-carousel" onLayout={measure} style={{gap:6,marginHorizontal:-gutter}}>
    {width>0&&(Platform.OS==='web'?
      // Browser snapping needs every event's snap target present, even when a
      // quick swipe or viewport resize skips past multiple cards at once.
      <ScrollView ref={webList} testID="profile-ticket-rail" horizontal showsHorizontalScrollIndicator={false}
        {...{dataSet:{activeEvent:groups[position]?.eventId}}}
        style={[railStyle,{scrollSnapType:'x mandatory',scrollPaddingInline:gutter+'px',overscrollBehaviorInline:'contain'} as ViewStyle]}
        contentContainerStyle={{paddingHorizontal:gutter,gap:GAP}} onScroll={onScroll} scrollEventThrottle={32}>
        {groups.map((item,index)=><View key={item.eventId}
          style={{width:cardWidth,scrollSnapAlign:index===0?'start':index===groups.length-1?'end':'center'} as ViewStyle}>
          <WalletSummaryPass group={item} now={now} onOpen={onOpen}/>
        </View>)}
      </ScrollView>:
      <FlatList ref={list} data={groups} testID="profile-ticket-rail" horizontal keyExtractor={group=>group.eventId}
      renderItem={({item})=><View style={{width:cardWidth}}><WalletSummaryPass group={item} now={now} onOpen={onOpen}/></View>}
      ItemSeparatorComponent={Gap} contentContainerStyle={{paddingHorizontal:gutter}}
      style={railStyle}
      getItemLayout={(_,index)=>({length:cardWidth,offset:gutter+stride*index,index})}
      directionalLockEnabled snapToOffsets={offsets} decelerationRate="fast" showsHorizontalScrollIndicator={false}
      initialNumToRender={3} windowSize={3} removeClippedSubviews={false}
      onScroll={onScroll} scrollEventThrottle={32}/>)}
    {Platform.OS==='web'&&<View style={{flexDirection:'row',alignItems:'center',alignSelf:'flex-end',marginEnd:gutter}}>
      <Arrow direction={-1} disabled={position===0} move={()=>go(position-1,!reduced)} label={copy('tickets.previousEvent')}/>
      <Arrow direction={1} disabled={position===groups.length-1} move={()=>go(position+1,!reduced)} label={copy('tickets.nextEventInList')}/>
    </View>}
  </View>;
}
function Arrow({direction,disabled,move,label}:{direction:-1|1;disabled:boolean;move:()=>void;label:string}) {
  const Icon=direction===-1?ChevronLeft:ChevronRight;
  return <MotionPressable static testID={direction===-1?'profile-ticket-prev':'profile-ticket-next'} accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    onPress={move} style={{width:44,minHeight:44,alignItems:'center',justifyContent:'center',opacity:disabled?.32:1}}><Icon size={17} color={colors.text}/></MotionPressable>;
}
