import { useLayoutEffect, useRef, type RefObject } from "react";
import type { FlatList } from "react-native";
import {
  cancelAnimation, useAnimatedScrollHandler, useSharedValue, withTiming, type SharedValue,
} from "react-native-reanimated";
import {
  easeEventHeader, headerSnapMs, openEventHeader, scrollEventHeader, type EventHeaderMode,
} from "@packages/app-core/studio/eventHeader";

type Options = {
  closed: SharedValue<number>; y: SharedValue<number>;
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
export function useCollapsibleHeader<T>(list: RefObject<FlatList<T> | null>, {
  active, searching, revision, hasQuery, filters, closed, y, travel, controlHeight, reduced,
}: Options) {
  const saved = useSharedValue(openEventHeader);
  const beforeQuery = useRef<{ y: number; filters: object } | null>(null);
  const lastRevision = useRef(revision);
  const focused = useRef(false);

  function display(mode: EventHeaderMode) {
    "worklet";
    move(closed, !searching && mode === "collapsed" ? 1 : 0, reduced);
  }
  const onScroll = useAnimatedScrollHandler(event => {
    if (!active) return;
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
    const state = saved.value;
    display(state.mode);
    if (entering || reset) {
      // Only restoring a tab or clearing criteria may reposition the list.
      move(y, state.y, reduced || reset);
      list.current?.scrollToOffset({ offset: state.y, animated: false });
    }
  }, [active, revision, hasQuery, filters, searching, reduced, saved, list, closed, y]);
  return onScroll;
}
