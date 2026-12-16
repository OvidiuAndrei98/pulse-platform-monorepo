import { useLayoutEffect, useRef } from "react";
import { Platform, type FlatList } from "react-native";
import {
  cancelAnimation, runOnUI, scrollTo, useAnimatedScrollHandler, useSharedValue, withTiming, type AnimatedRef, type SharedValue,
} from "react-native-reanimated";
import {
  easeEventHeader, headerSnapMs, openEventHeader, scrollEventHeader, type EventHeaderMode,
} from "@packages/app-core/studio/eventHeader";
import type { StudioEventsTab } from "@packages/app-core/studio/filters";

type Options = {
  tab: StudioEventsTab; presented: SharedValue<StudioEventsTab>;
  closed: SharedValue<number>; mode: SharedValue<EventHeaderMode>; y: SharedValue<number>;
  travel: number; controlHeight: number; reduced: boolean;
  active: boolean; searching: boolean; revision: number; hasQuery: boolean; filters: object;
};

function move(value: SharedValue<number>, target: number, reduced: boolean) {
  "worklet";
  cancelAnimation(value);
  value.value = reduced ? target : withTiming(target, {
    duration: headerSnapMs, easing: easeEventHeader,
  });
}

/** Only a change of destination starts a transition. A slow drag, momentum
 * and a stationary finger all let the current transition run to its end. */
export function useCollapsibleHeader<T>(list: AnimatedRef<FlatList<T>>, {
  active, searching, revision, hasQuery, filters, closed, mode, presented, tab, y, travel, controlHeight, reduced,
}: Options) {
  const saved = useSharedValue(openEventHeader);
  const beforeQuery = useRef<{ y: number; filters: object } | null>(null);
  const lastRevision = useRef(revision);
  const focused = useRef(false);

  function display(next: EventHeaderMode) {
    "worklet";
    if (mode.value === next) return;
    mode.value = next;
    move(closed, next === "collapsed" ? 1 : 0, reduced);
  }
  // Only the list depth belongs to a tab. At the top, align the first row
  // with the current header destination, even if its animation is in flight.
  function enter() {
    "worklet";
    if (searching) display("expanded");
    const previous = saved.value;
    const offset = mode.value === "collapsed" ? Math.max(travel, previous.y)
      : previous.mode === "collapsed" && previous.y <= travel ? 0 : previous.y;
    saved.value = { mode: mode.value, y: offset, intent: 0 };
    // The restored list already has this offset. Interpolating from the
    // outgoing list would briefly expose its posters through the header.
    y.value = offset;
    presented.value = tab;
    return { offset, changed: previous.y !== offset };
  }
  const onScroll = useAnimatedScrollHandler(event => {
    if (!active || presented.value !== tab) return;
    const max = event.contentSize.height - event.layoutMeasurement.height;
    const previous = saved.value;
    const next = scrollEventHeader(previous, event.contentOffset.y, max, travel, controlHeight, searching);
    if (next.y === previous.y) return;
    saved.value = next;
    y.value = next.y;
    if (next.mode !== previous.mode) display(next.mode);
  });

  useLayoutEffect(() => {
    const entering = active && !focused.current;
    focused.current = active;
    if (!active) return;
    const reset = lastRevision.current !== revision;
    lastRevision.current = revision;
    if (entering && !reset) {
      if (Platform.OS === "ios") {
        runOnUI(() => {
          "worklet";
          const { offset, changed } = enter();
          if (changed) scrollTo(list, 0, offset, false);
        })();
      } else {
        list.current?.scrollToOffset({ offset: enter().offset, animated: false });
      }
      return;
    }
    if (reset) {
      // Typing temporarily replaces the catalogue with results. Clearing
      // restores this tab unless the user also changed its filters.
      if (hasQuery && searching && !beforeQuery.current) beforeQuery.current = { y: saved.value.y, filters };
      const restore = !hasQuery && beforeQuery.current?.filters === filters ? beforeQuery.current.y : 0;
      if (!hasQuery) beforeQuery.current = null;
      saved.value = { ...openEventHeader, y: restore };
    } else if (searching) {
      saved.value = { ...openEventHeader, y: saved.value.y };
    }
    if (reset || searching) display("expanded");
    if (reset) {
      const offset = saved.value.y;
      y.value = offset;
      presented.value = tab;
      list.current?.scrollToOffset({ offset, animated: false });
    }
  }, [active, revision, hasQuery, filters, searching, reduced, saved, list, closed, mode, presented, tab, travel, y]);
  return onScroll;
}
