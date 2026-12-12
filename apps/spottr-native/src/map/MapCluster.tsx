import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '../ui/Text';
import { MapLiveBadge } from './IosEventPin';
import { CLUSTER_BACKGROUND, MAP_MARKER_HIT_SIZE, mapMarkerCount } from '@packages/app-core/maps/eventPin';

export function MapCluster({count,liveCount,selected}:{count:number;liveCount:number;selected:boolean}){
  return <View style={s.frame} accessible={false}>
    <LinearGradient pointerEvents="none" colors={['#38232e',CLUSTER_BACKGROUND,'#1b151b']} style={s.body}>
      <Text adjustsFontSizeToFit numberOfLines={1} style={s.count}>{mapMarkerCount(count,true)}</Text>
    </LinearGradient>
    {selected && <View pointerEvents="none" style={s.selection}/>}
    {liveCount>0&&<MapLiveBadge count={liveCount}/>}
  </View>;
}
const s=StyleSheet.create({
  frame:{width:MAP_MARKER_HIT_SIZE,height:MAP_MARKER_HIT_SIZE,overflow:'visible'},
  body:{position:'absolute',left:0,top:0,width:MAP_MARKER_HIT_SIZE,height:MAP_MARKER_HIT_SIZE,borderRadius:22,borderWidth:1,borderColor:'#e34b745c',alignItems:'center',justifyContent:'center',boxShadow:'inset 0 1px 0 #ffffff29,0 3px 9px #0007'},
  selection:{position:'absolute',top:0,bottom:0,left:0,right:0,borderWidth:1,borderRadius:22,borderColor:'#fff4f7'},
  count:{color:'#fff',fontSize:14,fontWeight:'700',fontVariant:['tabular-nums']},
});
