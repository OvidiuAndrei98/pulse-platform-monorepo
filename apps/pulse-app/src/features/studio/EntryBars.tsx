"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { entryFrame, entryMotion, entryPlot, followEntries, type EntryFrame, type EntryPlot } from "@packages/app-core/studio/entryChart";
import type { StudioOperations } from "@packages/app-core/studio/operations";
import s from "./mobileLiveSummary.module.css";

export function useEntryChart(data: StudioOperations, hour: boolean, ro: boolean) {
  const { asOf, scans: { clockMinutes: minutes } } = data;
  const [frame, update] = useState(() => entryFrame({ asOf, minutes, hour }));
  const [selection, select] = useState<number>();
  const [hidden, setHidden] = useState(false);
  const session = useRef(data.eventId);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  useLayoutEffect(() => {
    if (hidden) {
      select(undefined);
      return;
    }
    // A cached poll can predate the projected boundary when a tab regains focus.
    const reset = session.current !== data.eventId;
    session.current = data.eventId;
    return followEntries({ asOf, minutes, hour }, update, reset);
  }, [hidden, asOf, minutes, hour, data.eventId]);
  const plot = useMemo(() => entryPlot(frame, ro, selection), [frame, ro, selection]);
  return { frame, plot, select };
}

export function EntryBars({ frame, plot, select }: {
  frame: EntryFrame; plot: EntryPlot; select(time?: number): void;
}) {
  const reduced = useReducedMotion();
  const animate = frame.animate && !reduced;
  const ease = "easeOut" as const;
  return <div className={s.bars} data-testid="live-bars">
    {plot.slots.map(({ time, value, index, label, selected, height, opacity }) => (
      <motion.button key={frame.period + "-" + time} type="button" aria-label={label} aria-pressed={selected}
        disabled={index < 0} aria-hidden={index < 0} data-testid={index < 0 ? undefined : "entry-slot-" + index}
        style={{ width: 100 / frame.values.length + "%" }}
        initial={animate && frame.slide ? { x: (index + 1) * 100 + "%" } : false}
        animate={{ x: index * 100 + "%", opacity: selected ? 1 : opacity }}
        transition={{ duration: animate ? entryMotion.slide / 1000 : 0, ease }}
        onClick={() => select(selected ? undefined : time)}>
        <motion.i initial={false} data-empty={!value} animate={{ height }}
          transition={{ duration: animate ? plot.duration / 1000 : 0, delay: animate ? plot.delay / 1000 : 0, ease }}/>
      </motion.button>
    ))}
  </div>;
}
