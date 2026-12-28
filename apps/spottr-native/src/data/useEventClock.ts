import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { Event } from "./events";

type ClockEvent = Pick<Event, "startTime" | "endTime"> & {
  ticketTypes?: readonly {
    startSales:string; endSales:string;
    accessPolicy?:{startsAt:string;endsAt:string};
    groupOffer?:{startsAt:string;endsAt:string};
  }[];
};

export function useEventClock(event?: ClockEvent, nextDeadline?: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const boundaries = [
      event?.startTime,
      event?.endTime,
      ...(event?.ticketTypes?.flatMap((t) => [t.startSales,t.endSales,t.accessPolicy?.startsAt,t.accessPolicy?.endsAt,t.groupOffer?.startsAt,t.groupOffer?.endsAt]) ?? []),
    ].map((value) => Date.parse(value || ""));
    if (nextDeadline !== undefined) boundaries.push(nextDeadline);
    const currentTime = Date.now();
    const delay = Math.max(
      1,
      Math.min(60_000, ...boundaries.filter((value) => value > now).map((value) => value - currentTime + 1)),
    );
    const timer = setTimeout(() => setNow(Date.now()), delay);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(Date.now());
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [event, nextDeadline, now]);
  return now;
}
