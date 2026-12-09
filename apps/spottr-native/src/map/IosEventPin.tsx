import React, { useEffect, useLayoutEffect } from 'react';
import { Text } from '../ui/Text';
import { StyleSheet, View, type ViewProps } from 'react-native';
import NativeMaskedView from '@react-native-masked-view/masked-view';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useDerivedValue, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { ClipPath, Defs, Ellipse, FeGaussianBlur, Filter, Path, RadialGradient, Stop } from 'react-native-svg';
import {
  EVENT_MARKER_HEIGHT, EVENT_MARKER_BODY_CENTER_Y, LIVE_BADGE_BACKGROUND,
  IOS_EVENT_PIN_AURA_BLUR, IOS_EVENT_PIN_AURA_ORIGIN_Y, IOS_EVENT_PIN_CENTER_Y, IOS_EVENT_PIN_COLOR,
  IOS_EVENT_PIN_GLOW_RADIUS_X, IOS_EVENT_PIN_GLOW_RADIUS_Y, IOS_EVENT_PIN_GLOW_STOPS,
  IOS_EVENT_PIN_HEIGHT, IOS_EVENT_PIN_HIT_SIZE, IOS_EVENT_PIN_OUTLINE_COLOR, IOS_EVENT_PIN_OUTLINE_STROKE,
  IOS_EVENT_PIN_PATH, IOS_EVENT_PIN_SELECTED_HIT_SIZE, IOS_EVENT_PIN_SELECTED_SCALE, IOS_EVENT_PIN_SELECT_MS,
  IOS_EVENT_PIN_TIP_ORIGIN_Y, IOS_EVENT_PIN_VIEW_BOX, IOS_EVENT_PIN_WIDTH,
  LIVE_PIN_PERIOD_MS, LIVE_PIN_STATIC_OPACITY, LIVE_PIN_STATIC_SCALE, livePinAuraFrame,
} from './liveEventPin';

const MaskedView = NativeMaskedView as unknown as React.ComponentType<ViewProps & { maskElement: React.ReactElement }>;

function PinShape({ soft = false }: { soft?: boolean }) {
  return <Svg width={IOS_EVENT_PIN_WIDTH} height={IOS_EVENT_PIN_HEIGHT} viewBox={IOS_EVENT_PIN_VIEW_BOX}>
    {soft && <Defs><Filter id="live-feather" filterUnits="userSpaceOnUse" x={0} y={0} width={32} height={36}>
      <FeGaussianBlur stdDeviation={IOS_EVENT_PIN_AURA_BLUR}/>
    </Filter></Defs>}
    <Path d={IOS_EVENT_PIN_PATH} fill={IOS_EVENT_PIN_COLOR} filter={soft ? 'url(#live-feather)' : undefined}/>
  </Svg>;
}

function PinOutline() {
  return <View style={[s.layer, s.outline]} pointerEvents="none">
    <Svg width={IOS_EVENT_PIN_WIDTH} height={IOS_EVENT_PIN_HEIGHT} viewBox={IOS_EVENT_PIN_VIEW_BOX}>
      <Defs><ClipPath id="selected-pin-interior"><Path d={IOS_EVENT_PIN_PATH}/></ClipPath></Defs>
      <Path d={IOS_EVENT_PIN_PATH} fill="none" stroke={IOS_EVENT_PIN_OUTLINE_COLOR}
        strokeWidth={IOS_EVENT_PIN_OUTLINE_STROKE} strokeLinejoin="round" clipPath="url(#selected-pin-interior)"/>
    </Svg>
  </View>;
}

function LiveWave() {
  const elapsed = useSharedValue(0);
  useEffect(() => {
    elapsed.value = withRepeat(withTiming(LIVE_PIN_PERIOD_MS, {
      duration: LIVE_PIN_PERIOD_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never,
    }), -1, false, undefined, ReduceMotion.Never);
    return () => cancelAnimation(elapsed);
  }, [elapsed]);
  const frame = useDerivedValue(() => livePinAuraFrame(elapsed.value));
  const aura = useAnimatedStyle(() => ({ transform: [{ scale: frame.value.auraScale }], opacity: frame.value.auraOpacity }));
  const glow = useAnimatedStyle(() => ({ transform: [{ scale: frame.value.glowScale }], opacity: frame.value.glowOpacity }));
  return <>
    <Animated.View testID="ios-map-pin-live-aura" pointerEvents="none" style={[s.layer, s.aura, aura]}><PinShape soft/></Animated.View>
    <MaskedView pointerEvents="none" style={[s.layer, s.glow]} maskElement={<PinShape/>}>
      <Animated.View testID="ios-map-pin-live-glow" style={[s.animatedLayer, glow]}>
        <Svg width={IOS_EVENT_PIN_WIDTH} height={IOS_EVENT_PIN_HEIGHT} viewBox={IOS_EVENT_PIN_VIEW_BOX}>
          <Defs><RadialGradient id="live-core">
            {IOS_EVENT_PIN_GLOW_STOPS.map(stop => <Stop key={stop.offset} offset={stop.offset} stopColor={stop.color} stopOpacity={stop.opacity}/>)}
          </RadialGradient></Defs>
          <Ellipse cx={16} cy={IOS_EVENT_PIN_CENTER_Y} rx={IOS_EVENT_PIN_GLOW_RADIUS_X}
            ry={IOS_EVENT_PIN_GLOW_RADIUS_Y} fill="url(#live-core)"/>
        </Svg>
      </Animated.View>
    </MaskedView>
  </>;
}

export function IosEventPin({ selected, live, visible, reducedMotion }: {
  selected: boolean; live: boolean; visible: boolean; reducedMotion: boolean;
}) {
  const target = selected ? IOS_EVENT_PIN_SELECTED_SCALE : 1;
  const scale = useSharedValue(target);
  useLayoutEffect(() => {
    scale.value = reducedMotion ? target : withTiming(target, { duration: IOS_EVENT_PIN_SELECT_MS, easing: Easing.out(Easing.cubic) });
  }, [scale, target, reducedMotion]);
  useEffect(() => () => cancelAnimation(scale), [scale]);
  const selection = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <View style={[s.hitArea, selected && s.selected]} pointerEvents="box-only" accessible={false}>
    <Animated.View pointerEvents="none" style={[s.layer, s.artwork, selection]}>
      {live && <View pointerEvents="none" style={[s.layer,s.aura,{opacity:.16,transform:[{scale:1.09}]}]}><PinShape soft/></View>}
      {live && visible && (reducedMotion
        ? <View testID="ios-map-pin-live-static" style={[s.layer, s.aura, s.staticAura]}><PinShape soft/></View>
        : <LiveWave/>)}
      <View style={s.body}><PinShape/></View>
      {selected && <PinOutline/>}
    </Animated.View>
    {live && <MapLiveBadge selected={selected}/>}
  </View>;
}

const s = StyleSheet.create({
  hitArea: { width: IOS_EVENT_PIN_HIT_SIZE, height: EVENT_MARKER_HEIGHT, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  selected: { width: IOS_EVENT_PIN_SELECTED_HIT_SIZE },
  layer: { position: 'absolute', width: IOS_EVENT_PIN_WIDTH, height: IOS_EVENT_PIN_HEIGHT,
    left: '50%', marginLeft: -IOS_EVENT_PIN_WIDTH / 2, top: '50%', marginTop: -IOS_EVENT_PIN_HEIGHT / 2 },
  artwork: { top:EVENT_MARKER_BODY_CENTER_Y, overflow: 'visible', transformOrigin: ['50%', IOS_EVENT_PIN_TIP_ORIGIN_Y, 0] },
  body: { zIndex: 1 },
  animatedLayer: { transformOrigin: ['50%', IOS_EVENT_PIN_AURA_ORIGIN_Y, 0] },
  aura: { overflow: 'visible', transformOrigin: ['50%', IOS_EVENT_PIN_AURA_ORIGIN_Y, 0] },
  glow: { zIndex: 2 },
  outline: { zIndex: 3 },
  staticAura: { transform: [{ scale: LIVE_PIN_STATIC_SCALE }], opacity: LIVE_PIN_STATIC_OPACITY },
});

export function MapLiveBadge({count,selected=false}:{count?:number;selected?:boolean}){return <View pointerEvents="none" style={{position:'absolute',top:count?4:selected?7:12,alignSelf:'center',zIndex:4,borderRadius:7,borderCurve:'continuous',borderWidth:1,borderColor:'#ff7ca33b',backgroundColor:LIVE_BADGE_BACKGROUND,paddingHorizontal:6,paddingVertical:2,minHeight:20,boxShadow:'inset 0 1px 0 #ffffff17,0 2px 5px #0005'}}><Text style={{color:'#fff',fontSize:11,lineHeight:14,fontWeight:'600',letterSpacing:.25}}>{count?count+' LIVE':'LIVE'}</Text></View>;}
