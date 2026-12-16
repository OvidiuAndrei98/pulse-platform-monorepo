import React from "react";
import { StyleSheet, type ViewProps } from "react-native";
import Animated from "react-native-reanimated";
import NativeMaskedView from "@react-native-masked-view/masked-view";
import { BlurView, type BlurTargetView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";

const Mask = NativeMaskedView as unknown as React.ComponentType<ViewProps & { maskElement: React.ReactElement }>;
type Props = { target: React.RefObject<React.ComponentRef<typeof BlurTargetView> | null>; matte: boolean; style: React.ComponentProps<typeof Animated.View>["style"] };

// One static mask and one local blur. The parent moves their lower edge with the tabs.
export function EventHeaderBackdrop({ target, matte, style }: Props) {
  return <Animated.View testID="studio-header-backdrop" pointerEvents="none" style={style}>
    <Mask style={StyleSheet.absoluteFill} maskElement={
      <LinearGradient style={StyleSheet.absoluteFill} colors={["black", "black", "transparent"]} locations={[0, .66, 1]} />
    }>
      {!matte && <BlurView style={StyleSheet.absoluteFill} blurTarget={target}
        blurMethod="dimezisBlurViewSdk31Plus" intensity={42} tint="dark" />}
      <LinearGradient style={StyleSheet.absoluteFill}
        colors={["#09090bf5", "#09090bd4", "#09090b75", "#09090b00"]} locations={[.1, .46, .79, 1]} />
    </Mask>
  </Animated.View>;
}
