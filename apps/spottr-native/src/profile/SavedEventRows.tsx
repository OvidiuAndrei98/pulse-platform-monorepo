import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Bookmark } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { formatDate, type Event } from '../data/events';
import { seedEvent } from '../data/queries';
import type { RootParamList } from '../navigation/types';
import { usePreferences } from '../usePreferences';
import { EventImage } from '../ui/common';
import { MotionPressable } from '../ui/MotionPressable';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';

export const profilePanel = {borderRadius:26,borderCurve:'continuous' as const,backgroundColor:colors.profilePanel,overflow:'hidden' as const};

export function SavedEventRows({events}:{events:readonly Event[]}) {
  const navigation=useNavigation<NativeStackNavigationProp<RootParamList>>();
  const {copy,language,toggleSaved}=usePreferences();
  return <View style={profilePanel} testID="profile-saved-rows">
    {events.map((event,index)=><React.Fragment key={event.id}>
      {index>0&&<View style={s.rule}/>}
      <View style={s.row} testID={'saved-row-'+event.id}>
        <MotionPressable static accessibilityRole="button" testID={'saved-open-'+event.id} onPress={()=>{seedEvent(event);navigation.navigate('Event',{id:event.id});}} style={s.open}>
          <EventImage uri={event.bannerUrl} fallback="neutral" style={s.image}/>
          <View style={s.details}><Text style={s.title}>{event.title}</Text><Text style={s.meta}>{[formatDate(event.startTime,language),event.locationName].filter(Boolean).join(' · ')}</Text></View>
        </MotionPressable>
        <MotionPressable static accessibilityRole="button" accessibilityLabel={copy('profileWallet.removeSaved')+': '+event.title} testID={'saved-bookmark-'+event.id} onPress={()=>toggleSaved(event)} style={s.bookmark}>
          <Bookmark size={18} color={colors.accent} fill={colors.accent}/>
        </MotionPressable>
      </View>
    </React.Fragment>)}
  </View>;
}
const s=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',paddingEnd:8},rule:{height:StyleSheet.hairlineWidth,backgroundColor:'#38383a',marginStart:88,marginEnd:14},
  open:{flex:1,minWidth:0,minHeight:84,paddingVertical:10,paddingStart:14,flexDirection:'row',alignItems:'center',gap:12},
  image:{width:62,height:62,borderRadius:12,flexShrink:0},details:{flex:1,minWidth:0,gap:4},
  title:{fontSize:15,fontWeight:'600',color:colors.text},meta:{color:colors.muted,fontSize:13,lineHeight:19},
  bookmark:{width:44,minHeight:48,alignItems:'center',justifyContent:'center',flexShrink:0},
});
