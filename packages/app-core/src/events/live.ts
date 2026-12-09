export type TimedEvent = { startTime?: string; endTime?: string; status?: string };

export function isEventPublic(event: Pick<TimedEvent, 'status'>) {
  return !event.status || event.status === 'published';
}

/** Same inclusive-start/exclusive-end rule as the existing event catalog.
 * A cached server flag or a calendar day is not evidence that an event is live. */
export function isEventLive(event: TimedEvent, now = Date.now()) {
  return isEventPublic(event) && Date.parse(event.startTime ?? '') <= now && now < Date.parse(event.endTime ?? '');
}

export function nextLiveBoundary(events: readonly TimedEvent[], now: number) {
  return Math.min(now + 60_000, ...events.flatMap(event => [Date.parse(event.startTime ?? ''), Date.parse(event.endTime ?? '')]).filter(time => time > now));
}
