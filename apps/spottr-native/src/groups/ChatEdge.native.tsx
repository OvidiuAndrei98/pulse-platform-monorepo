import React from 'react';
import {Animated,Platform,StyleSheet,View,type ViewInstance,type ViewProps} from 'react-native';
import NativeMaskedView from '@react-native-masked-view/masked-view';
import {LinearGradient} from 'expo-linear-gradient';
import {BlurTargetView,BlurView,type BlurViewProps} from 'expo-blur';
import {useReducedTransparencyPreference} from '../ui/useReducedTransparencyPreference';

const MaskedView=NativeMaskedView as unknown as React.ComponentType<ViewProps&{maskElement:React.ReactElement}>;
const androidBlur=Platform.OS==='android'&&Platform.Version>=31;
export const ChatBackdrop=androidBlur?BlurTargetView:View;

type Props={
  top?:number;
  height?:number;
  opacity:Animated.Value;
  target:React.RefObject<ViewInstance|null>;
};

export function ChatEdge({top,height,opacity,target}:Props) {
  const reduced=useReducedTransparencyPreference();
  const ios=Platform.OS==='ios';
  const blur=ios?!reduced:androidBlur;
  const upper=height!==undefined;
  // Expo types the target with ComponentRef<typeof View>. This RN version
  // exposes the host view via ViewInstance instead.
  const blurTarget=target as BlurViewProps['blurTarget'];
  // Match the widest horizontal inset of the dock during keyboard travel.
  const bounds=upper?{height,bottom:undefined}:{top,left:-24,right:-24};
  // Keep the iOS effect and its ancestors at full opacity. Only its mask
  // fades. On Android keep the hardware mask static as the list scrolls.
  const mask=<Animated.View style={[StyleSheet.absoluteFill,ios&&{opacity}]}>
    {/* Anchor the fade to the subtitle, independent of the status bar height. */}
    {upper?
      <>
        <View style={{flex:1,backgroundColor:'#000'}}/>
        <LinearGradient style={{height:42}}
          colors={['#000','#000000fb','#000000f0','#000000da','#000000b7','#00000089','#00000058','#0000002a','#00000008','#0000']}
          locations={[0,7/42,13/42,19/42,24/42,28/42,32/42,36/42,40/42,1]}/>
      </>:
      <>
        <LinearGradient style={{height:40}}
          colors={['#0000','#0000001f','#0000004d','#00000087','#000000c2','#000000ed','#000']}
          locations={[0,.15,.3,.5,.7,.87,1]}/>
        <View style={{flex:1,backgroundColor:'#000'}}/>
      </>}
  </Animated.View>;
  return <Animated.View pointerEvents="none" testID={upper?'group-header-fade':'group-dock-fade'}
    style={[StyleSheet.absoluteFill,bounds,{overflow:'hidden'},!ios&&{opacity}]}>
    <MaskedView style={StyleSheet.absoluteFill} maskElement={mask}>
      {blur&&<BlurView style={StyleSheet.absoluteFill} intensity={upper?55:44} tint="dark"
        blurTarget={androidBlur?blurTarget:undefined} blurMethod={androidBlur?'dimezisBlurViewSdk31Plus':undefined}/>}
      <View style={[StyleSheet.absoluteFill,{backgroundColor:!blur?'#07070b':upper?'#07070b8c':'#07070b42'}]}/>
    </MaskedView>
  </Animated.View>;
}
