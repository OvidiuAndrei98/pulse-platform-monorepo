import { timeLabel } from "./summary";

const minute = 60_000;
const steps = [1, 1.5, 2, 3, 4, 5, 10];
export const entryMotion = { grow: 225, slide: 300, resize: 400 } as const;

export function entryLimit(peak: number) {
  let base = 1;
  while (peak > base * 10) base *= 10;
  return Math.max(5, base * steps.find(step => step * base >= peak)!);
}

type Snapshot = { asOf: string; minutes?: readonly number[]; hour: boolean };
export type EntryFrame = {
  at: number; active: number; period: number; values: number[]; times: string[];
  available: boolean; count: number; limit: number; lowSince?: number;
  slide: boolean; leaving: number; resize: boolean; animate: boolean;
};

/** Epoch keys keep a scan attached to its minute even through midnight or a repeated local hour. */
export function entryFrame({ asOf, minutes, hour }: Snapshot, previous?: EntryFrame, boundary?: number): EntryFrame {
  const received = Date.parse(asOf);
  const period = hour ? 5 * minute : minute;
  const at = boundary ?? received;
  // A poll captured just before a boundary may arrive after the local slide.
  // Don't roll the chart back or let a stale timer overwrite a newer response.
  if (previous?.period === period && previous.available && at < previous.at) return previous;
  const active = Math.floor(at / period) * period;
  const available = Number.isFinite(received) && minutes?.length === 60
    && minutes.every(value => Number.isSafeInteger(value) && value >= 0);
  const size = hour ? 12 : 15;
  const start = active - (size - 1) * period;
  const values: number[] = available ? Array(size).fill(0) : [];
  if (available) {
    const lastMinute = Math.floor(received / minute) * minute;
    minutes.forEach((value, i) => {
      const index = Math.floor((lastMinute - (59 - i) * minute - start) / period);
      if (index >= 0 && index < size) values[index] = values[index]! + value;
    });
  }
  const prior = available && previous?.available && previous.period === period &&
    at - previous.at <= 90_000 && active - previous.active <= period ? previous : undefined;
  const slide = !!prior && active !== prior.active;
  const times = prior && !slide ? prior.times : available ? [0, size / 3, size * 2 / 3, size - 1]
    .map(i => timeLabel(start + i * period)) : [];
  const peak = Math.max(0, ...values);
  const target = entryLimit(peak);
  let limit = prior?.limit ?? target;
  let lowSince: number | undefined;
  if (peak > limit) limit = target;
  else if (target < limit && peak <= limit / 2) {
    // A departing peak left at the clock boundary. A correction starts the
    // hold at its observation time, even when it arrives partway into a bin.
    lowSince = prior?.lowSince ?? (prior && slide && prior.values[0]! > limit / 2 ? active : at);
    if (at - lowSince >= period) {
      limit = target;
      lowSince = undefined;
    }
  }
  return {
    at, active, period, values, times, available, count: values.reduce((a, b) => a + b, 0),
    limit, lowSince, slide, leaving: prior && slide ? prior.values[0]! : 0,
    resize: !!prior && prior.limit !== limit, animate: !!prior,
  };
}

// Project only an imminent boundary between two normal 15s polls. Never keep
// advancing stale data while offline, and never start another network poll.
export function followEntries(snapshot: Snapshot, update: (next: (last: EntryFrame) => EntryFrame) => void, reset: boolean) {
  const at = Date.parse(snapshot.asOf);
  const period = snapshot.hour ? 5 * minute : minute;
  const boundary = (Math.floor(at / period) + 1) * period;
  update(last => entryFrame(snapshot, reset ? undefined : last));
  if (!snapshot.minutes || !Number.isFinite(at) || boundary - at > 30_000) return;
  const timer = setTimeout(() => update(last => last.at >= boundary ? last : entryFrame(snapshot, last, boundary)), boundary - at);
  return () => clearTimeout(timer);
}

function slotTime(frame: EntryFrame, index: number) {
  return frame.active - (frame.values.length - 1 - index) * frame.period;
}

export function entryLabel(frame: EntryFrame, index: number, ro: boolean) {
  const time = slotTime(frame, index);
  const end = time === frame.active ? (ro ? "acum" : "now") : timeLabel(time + frame.period);
  const value = frame.values[index];
  const unit = ro ? (value === 1 ? "intrare" : "intrări") : (value === 1 ? "entry" : "entries");
  return timeLabel(time) + "–" + end + " · " + value + " " + unit;
}

export function entryPlot(frame: EntryFrame, ro: boolean, selected?: number) {
  const { values, limit, resize, slide } = frame;
  const slots = (slide ? [frame.leaving, ...values] : values).map((value, position) => {
    const index = slide ? position - 1 : position;
    const time = slotTime(frame, index);
    return {
      time, value, index, label: index < 0 ? "" : entryLabel(frame, index, ro), selected: index >= 0 && selected === time,
      height: value ? 56 * value / limit : 2,
      opacity: index < 0 ? 0 : value ? 0.28 + 0.72 * Math.pow((index + 1) / values.length, 2) : 1,
    };
  });
  return {
    slots, detail: slots.find(slot => slot.selected)?.label,
    duration: resize ? entryMotion.resize : entryMotion.grow,
    delay: resize && slide ? entryMotion.slide : 0,
    scale: (ro ? "Scară" : "Scale") + " 0–" + limit,
  };
}

export type EntryPlot = ReturnType<typeof entryPlot>;
