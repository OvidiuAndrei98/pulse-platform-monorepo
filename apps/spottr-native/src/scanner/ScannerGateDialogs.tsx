import React, { useEffect } from "react";
import { View, StyleSheet } from "react-native";
import Animated, {
  cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from "react-native-reanimated";
import { colors } from "../ui/theme";
import { useReducedMotionPreference } from "../ui/useReducedMotionPreference";

const SWEEP_INSET_PERCENT = 7.5;

function ScanLineSweep() {
  const reduced = useReducedMotionPreference();
  const progress = useSharedValue(reduced ? 0.5 : 0);
  useEffect(() => {
    if (reduced) {
      progress.value = 0.5;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.Never }),
      -1,
      true,
      undefined,
      ReduceMotion.Never,
    );
    return () => cancelAnimation(progress);
  }, [progress, reduced]);
  // Translate a frame-sized layer. Its percentage follows the actual square
  // during keyboard transitions without measuring it or restarting the loop.
  const motion = useAnimatedStyle(() => {
    const position = SWEEP_INSET_PERCENT + (100 - 2 * SWEEP_INSET_PERCENT) * progress.value;
    return { transform: [{ translateY: `${position}%` as const }] };
  });
  return (
    <Animated.View style={[StyleSheet.absoluteFill, motion]}>
      <View testID="scanner-scan-line" style={[s.laser, s.sweep]} />
    </Animated.View>
  );
}

export function ScannerFrame({ active, success }: { active: boolean; success?: boolean }) {
  const pulse = useSharedValue(0);
  const reduced = useReducedMotionPreference();
  useEffect(() => {
    pulse.value = success && !reduced ? 1 : 0;
    if (success && !reduced) pulse.value = withTiming(0, { duration: 410 });
  }, [success, reduced, pulse]);
  const outline = useAnimatedStyle(() => ({ opacity: pulse.value * .75 }));
  return <View testID="scanner-camera-frame" style={s.frame}>
    {[s.topLeft, s.topRight, s.bottomLeft, s.bottomRight].map((style, i) => (
      <View key={i} style={[s.corner, style, success && {borderColor:colors.success}]} />
    ))}
    <Animated.View style={[StyleSheet.absoluteFill, { borderRadius:26, borderWidth:3, borderColor:colors.success }, outline]} />
    {active && <ScanLineSweep />}
  </View>;
}

const s = StyleSheet.create({
  laser: { height: 2, position: "absolute", backgroundColor: colors.accent },
  sweep: { left: "7.5%", right: "7.5%", top: -1 },
  frame: { height: "100%", aspectRatio: 1, overflow: "hidden" },
  corner: {
    position: "absolute",
    borderColor: colors.accent,
    width: "33%",
    height: "33%",
    maxWidth: 40,
    maxHeight: 40,
  },
  topLeft: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 26 },
  topRight: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 26 },
  bottomLeft: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 26 },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 26,
  },
});
