import React,{useEffect,useRef} from 'react';
import {Animated,Platform,Pressable,StyleSheet,View,type GestureResponderEvent} from 'react-native';
import Svg,{Defs,RadialGradient,Rect,Stop} from 'react-native-svg';
import {useIsFocused} from '@react-navigation/native';
import {supportsLiquidGlass} from '../ui/GlassSurface';
import {useReducedMotionPreference} from '../ui/useReducedMotionPreference';
import {useChatMatte} from './useChatMatte';
import {GroupControlSurface} from './GroupGlassControls';

export function GroupPin({children,label,testID,onPress}:{children:React.ReactNode;label:string;testID?:string;onPress:()=>void}){
 const matte=useChatMatte(),motion=useReducedMotionPreference(),focused=useIsFocused();
 const native=supportsLiquidGlass&&!matte;
 const opacity=useRef(new Animated.Value(0)).current;
 const position=useRef(new Animated.ValueXY()).current;
 const drag=useRef(new Animated.ValueXY()).current;
 const stretch=!native&&!motion&&!matte;
 const start=useRef<{x:number;y:number;left:number;top:number}|undefined>(undefined);
 const cancelled=useRef(false),last=useRef(-Infinity);
 const fade=(value:number)=>{
  if(native&&!motion)return;
  if(!stretch){opacity.setValue(value);return}
  if(!value)Animated.timing(drag,{toValue:{x:0,y:0},duration:210,useNativeDriver:Platform.OS!=='web'}).start();
  Animated.timing(opacity,{toValue:value,duration:value?95:210,useNativeDriver:Platform.OS!=='web'}).start();
 };
 function cancel(){
  cancelled.current=true;
  start.current=undefined;
  fade(0);
 }
 useEffect(()=>{
  if(!focused)cancel();
  return ()=>{
   cancelled.current=true;
   start.current=undefined;
   opacity.stopAnimation();
   opacity.setValue(0);
   drag.stopAnimation();
   drag.setValue({x:0,y:0});
  };
 },[focused,opacity,drag,native,stretch]);
 const move=(e:GestureResponderEvent)=>{
  const origin=start.current;
  if(!origin)return;
  const dx=e.nativeEvent.pageX-origin.x,dy=e.nativeEvent.pageY-origin.y;
  if(Math.hypot(dx,dy)>14){cancel();return}
  if(stretch){
   drag.setValue({x:dx*.28,y:dy*.28});
   position.setValue({x:origin.left+dx-100,y:origin.top+dy-100});
  }
 };
 // GlassView mounts its children in the UIKit effect's contentView. Keep
 // both the hit target and all visible content there, as in GlassPressable.
 const target=<Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label}
  style={styles.pin} disabled={!focused}
  onPressIn={e=>{
   cancelled.current=false;
   const {pageX:x,pageY:y,locationX:left,locationY:top}=e.nativeEvent;
   start.current={x,y,left,top};
   if(stretch)drag.stopAnimation();
   move(e);fade(1);
  }}
  onPressMove={move} onTouchCancel={cancel} onPressOut={()=>{start.current=undefined;fade(0)}}
  onPress={()=>{
   if(!focused||cancelled.current||Date.now()-last.current<400)return;
   last.current=Date.now();onPress();
  }}>
  {(!native||motion)&&<View pointerEvents="none" style={[StyleSheet.absoluteFill,styles.reflection,native&&{borderWidth:0}]}>
   <Animated.View style={[motion||matte?[StyleSheet.absoluteFill,{backgroundColor:'#ffffff21'}]:{width:200,height:200,transform:position.getTranslateTransform()},{opacity}]}>
    {!motion&&!matte&&<Svg width={200} height={200}><Defs><RadialGradient id="pinLight" cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor="white" stopOpacity={.26}/><Stop offset="1" stopColor="white" stopOpacity={0}/></RadialGradient></Defs><Rect width="100%" height="100%" fill="url(#pinLight)"/></Svg>}
   </Animated.View>
  </View>}
  <View pointerEvents="none" accessible={false} style={styles.content}>{children}</View>
 </Pressable>;
 const surface=<GroupControlSurface accessible={false} interactive={native&&!motion}
   style={[styles.pin,styles.glass,matte&&styles.matte]} tintColor="#19191f77" glassEffectStyle="regular">
  {target}
 </GroupControlSurface>;
 if(!stretch)return surface;
 return <Animated.View style={[styles.pin,{transform:[
  ...drag.getTranslateTransform(),
  {scaleX:opacity.interpolate({inputRange:[0,1],outputRange:[1,1.018]})},
  {scaleY:opacity.interpolate({inputRange:[0,1],outputRange:[1,1.055]})},
 ]}]}>{surface}</Animated.View>;
}
const styles=StyleSheet.create({
 pin:{position:'relative',borderRadius:22,width:'100%'},
 matte:{backgroundColor:'#26262a',...Platform.select({web:{backdropFilter:'none'}})},
 reflection:{borderRadius:22,overflow:'hidden',borderColor:'#ffffff18',borderWidth:1},
 glass:{borderRadius:22,borderCurve:'continuous',backgroundColor:Platform.OS==='web'?'#232329be':'#27272cea',...Platform.select({web:{backdropFilter:'blur(24px) saturate(135%)'}})},
 content:{flexDirection:'row',alignItems:'center',gap:9,paddingHorizontal:12,paddingVertical:9,minHeight:64},
});
