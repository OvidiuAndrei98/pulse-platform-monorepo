import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Text } from '../ui/Text';
import { MapLiveBadge } from './IosEventPin';
import { CLUSTER_BACKGROUND, LIVE_PIN_PERIOD_MS } from '@packages/app-core/maps/eventPin';

export function MapCluster({count,liveCount,reducedMotion,visible,label}:{count:number;liveCount:number;reducedMotion:boolean;visible:boolean;label:string}){
  const phase=useSharedValue(0);
  useEffect(()=>{
    if(!liveCount||reducedMotion||!visible){cancelAnimation(phase);return;}
    phase.value=withRepeat(withTiming(1,{duration:LIVE_PIN_PERIOD_MS,easing:Easing.linear,reduceMotion:ReduceMotion.Never}),-1,false,undefined,ReduceMotion.Never);
    return()=>cancelAnimation(phase);
  },[phase,!!liveCount,reducedMotion,visible]);
  const aura=useAnimatedStyle(()=>({opacity:liveCount?(reducedMotion ? .12 :.07+.16*Math.max(0,1-Math.abs(phase.value-.25)/.4)):0,transform:[{scale:reducedMotion?1.12:1.07+.27*phase.value}]}));
  return <View style={s.frame} accessible accessibilityRole="button" accessibilityLabel={label}>
    <View pointerEvents="none" style={[s.circle,s.back]}/>
    {liveCount>0&&<Animated.View pointerEvents="none" style={[s.circle,s.aura,aura]}/>}
    <LinearGradient pointerEvents="none" colors={['#38232e',CLUSTER_BACKGROUND,'#1b151b']} style={[s.circle,s.body]}>
      <Text style={s.count}>{count}</Text>
    </LinearGradient>
    {liveCount>0&&<MapLiveBadge count={liveCount}/>}
  </View>;
}
const s=StyleSheet.create({
  frame:{width:64,height:80,overflow:'visible'},
  circle:{position:'absolute',left:10,top:26,width:44,height:44,borderRadius:22},
  back:{transform:[{translateX:3},{translateY:3}],backgroundColor:'#361722',borderWidth:1,borderColor:'#b9426452'},
  body:{borderWidth:1,borderColor:'#e34b745c',alignItems:'center',justifyContent:'center',boxShadow:'inset 0 1px 0 #ffffff29,0 3px 9px #0007'},
  count:{color:'#fff',fontSize:14,fontWeight:'700',fontVariant:['tabular-nums']},
  aura:{backgroundColor:'#ff0050',boxShadow:'0 0 8px #ff005044'},
});
