import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { entryFrame, entryMotion, entryPlot, followEntries, type EntryFrame, type EntryPlot } from "@packages/app-core/studio/entryChart";
import type { StudioOperations } from "@packages/app-core/studio/operations";

export function useEntryChart(data: StudioOperations, hour: boolean, ro: boolean) {
  const { asOf, scans: { clockMinutes: minutes } } = data;
  const [frame, update] = useState(() => entryFrame({ asOf, minutes, hour }));
  const [selection, select] = useState<number>();
  const focused = useIsFocused();
  const [active, setActive] = useState(AppState.currentState !== "background");
  const pausedAt = useRef<string | null>(null);
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => setActive(state === "active"));
    return () => sub.remove();
  }, []);
  useLayoutEffect(() => {
    if (!active || !focused) {
      pausedAt.current = asOf;
      select(undefined);
      return;
    }
    const reset = pausedAt.current !== null;
    if (pausedAt.current !== asOf) pausedAt.current = null;
    return followEntries({ asOf, minutes, hour }, update, reset);
  }, [active, focused, asOf, minutes, hour]);
  const plot = useMemo(() => entryPlot(frame, ro, selection), [frame, ro, selection]);
  return { frame, plot, select };
}

const easing = Easing.out(Easing.cubic);
type Props = { frame: EntryFrame; plot: EntryPlot; select(time?: number): void };

function Column({ slot, frame, plot, select, gap, reduced }: Props & {
  slot: EntryPlot["slots"][number]; gap: number; reduced: boolean;
}) {
  const { index, height, opacity, selected, time, value } = slot;
  const animate = frame.animate && !reduced;
  const x = useSharedValue(index + (animate && frame.slide ? 1 : 0));
  const size = useSharedValue(height);
  const alpha = useSharedValue(opacity);
  const { delay, duration } = plot;
  useLayoutEffect(() => {
    x.value = animate ? withTiming(index, { duration: entryMotion.slide, easing }) : index;
    alpha.value = animate ? withTiming(opacity, { duration: entryMotion.grow, easing }) : opacity;
  }, [x, alpha, index, opacity, animate]);
  useLayoutEffect(() => {
    if (!animate) size.value = height;
    else {
      const change = withTiming(height, { duration, easing });
      size.value = delay ? withDelay(delay, change) : change;
    }
  }, [size, height, animate, duration, delay]);
  const position = useAnimatedStyle(() => ({ transform: [{ translateX: `${100 * x.value}%` }] }));
  const fill = useAnimatedStyle(() => ({ height: size.value, opacity: selected ? 1 : alpha.value }));
  return <Animated.View style={[styles.slot, { width: `${100 / frame.values.length}%` }, position]}
    pointerEvents={index < 0 ? "none" : "auto"} aria-hidden={index < 0}>
    <Pressable accessibilityRole="button" accessibilityLabel={slot.label} accessibilityState={{ selected }}
      testID={index < 0 ? undefined : "entry-slot-" + index} disabled={index < 0}
      style={[styles.hit, { paddingHorizontal: gap / 2 }]} onPress={() => select(selected ? undefined : time)}>
      <Animated.View style={[styles.bar, !value && styles.zero, selected && styles.selected, fill]}/>
    </Pressable>
  </Animated.View>;
}

export function EntryBars({ compact, ...props }: Props & { compact: boolean }) {
  const reduced = useReducedMotion();
  const gap = compact ? 4 : 7;
  return <View style={[styles.plot, { marginHorizontal: -gap / 2 }]} testID="live-bars">
    {props.plot.slots.map(slot => <Column key={props.frame.period + "-" + slot.time} {...props}
      slot={slot} gap={gap} reduced={reduced}/>)}
  </View>;
}

const styles = StyleSheet.create({
  plot: { height: 56, marginTop: 4, overflow: "hidden" },
  slot: { position: "absolute", left: 0, top: 0, bottom: 0 },
  hit: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  bar: { width: "100%", borderRadius: 6, backgroundColor: "#ff0050" },
  zero: { width: "65%", backgroundColor: "#525158" },
  selected: { backgroundColor: "#ff84a9" },
});
