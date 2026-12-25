import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { useSummaryFocus } from "./SummaryPane";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { entryFrame, entryMotion, entryPlot, followEntries, type EntryFrame, type EntryPlot } from "@packages/app-core/studio/entryChart";
import type { StudioOperations } from "@packages/app-core/studio/operations";

export function useEntryChart(data: StudioOperations, hour: boolean, ro: boolean) {
  const { asOf, scans: { clockMinutes: minutes } } = data;
  const [frame, update] = useState(() => entryFrame({ asOf, minutes, hour }));
  const [selection, select] = useState<number>();
  const focused = useSummaryFocus();
  const [active, setActive] = useState(AppState.currentState !== "background");
  const session = useRef(data.eventId);
  useEffect(() => {
    const sub = AppState.addEventListener("change", state => setActive(state === "active"));
    return () => sub.remove();
  }, []);
  useLayoutEffect(() => {
    if (!active || !focused) {
      select(undefined);
      return;
    }
    // A cached poll can predate the projected boundary when a tab regains focus.
    const reset = session.current !== data.eventId;
    session.current = data.eventId;
    return followEntries({ asOf, minutes, hour }, update, reset);
  }, [active, focused, asOf, minutes, hour, data.eventId]);
  const plot = useMemo(() => entryPlot(frame, ro, selection), [frame, ro, selection]);
  return { frame, plot, select };
}

const easing = Easing.out(Easing.cubic);
type Props = { frame: EntryFrame; plot: EntryPlot; select(time?: number): void };

type ColumnProps = EntryPlot["slots"][number] & Pick<EntryPlot, "delay" | "duration"> & {
  select: Props["select"]; gap: number; count: number; animate: boolean; slide: boolean;
};

// Only pass the values this bar paints. A new snapshot object or a selection
// on another bar shouldn't restart all of the animated styles.
const Column = React.memo(function Column({
  index, height, opacity, selected, time, value, label, animate, slide, count, delay, duration, select, gap,
}: ColumnProps) {
  const x = useSharedValue(index + (animate && slide ? 1 : 0));
  useLayoutEffect(() => {
    x.value = animate ? withTiming(index, { duration: entryMotion.slide, easing }) : index;
  }, [x, index, animate]);
  const position = useAnimatedStyle(() => ({ transform: [{ translateX: `${100 * (animate ? x.value : index)}%` }] }));
  const fill = useAnimatedStyle(() => {
    if (!animate) return { height, opacity: selected ? 1 : opacity };
    const change = withTiming(height, { duration, easing });
    return {
      height: delay ? withDelay(delay, change) : change,
      opacity: selected ? 1 : withTiming(opacity, { duration: entryMotion.grow, easing }),
    };
  });
  return <Animated.View style={[styles.slot, { width: `${100 / count}%` }, position]}
    pointerEvents={index < 0 ? "none" : "auto"} aria-hidden={index < 0}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
      testID={index < 0 ? undefined : "entry-slot-" + index} disabled={index < 0}
      style={[styles.hit, { paddingHorizontal: gap / 2 }]} onPress={() => select(selected ? undefined : time)}>
      <Animated.View style={[styles.bar, !value && styles.zero, selected && styles.selected, fill]}/>
    </Pressable>
  </Animated.View>;
});

export const EntryBars = React.memo(function EntryBars({ compact, plot, frame, select }: Props & { compact: boolean }) {
  const reduced = useReducedMotion();
  const gap = compact ? 4 : 7;
  // One extra column holds the outgoing interval. Each visible time retains
  // its column during a slide; changing ranges reuses the same native views.
  const poolSize = frame.values.length + 1;
  return <View style={[styles.plot, { marginHorizontal: -gap / 2 }]} testID="live-bars">
    {plot.slots.map(slot => <Column key={(slot.time / frame.period) % poolSize} {...slot}
      animate={frame.animate && !reduced} slide={frame.slide} count={frame.values.length}
      gap={gap} delay={plot.delay} duration={plot.duration} select={select}/>)}
  </View>;
});

const styles = StyleSheet.create({
  plot: { height: 56, marginTop: 4, overflow: "hidden" },
  slot: { position: "absolute", left: 0, top: 0, bottom: 0 },
  hit: { flex: 1, justifyContent: "flex-end", alignItems: "center" },
  bar: { width: "100%", borderRadius: 6, backgroundColor: "#ff0050" },
  zero: { width: "65%", backgroundColor: "#525158" },
  selected: { backgroundColor: "#ff84a9" },
});
