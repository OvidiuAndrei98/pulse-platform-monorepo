type Session = { startTime: string; endTime: string; cancelled?: boolean };
export type TimedEvent = {
  startTime?: string;
  endTime?: string;
  status?: string;
  program?: { mode: string; sessions?: readonly Session[] } | null;
};

export function isEventPublic(event: Pick<TimedEvent, 'status'>) {
  return !event.status || event.status === 'published';
}

function covers(event: TimedEvent, now: number) {
  return Date.parse(event.startTime ?? '') <= now && now < Date.parse(event.endTime ?? '');
}

/** Public opening hours, independent of doors, scanning and last admission. */
export function isEventLive(event: TimedEvent, now = Date.now()) {
  if (!isEventPublic(event) || !covers(event, now)) return false;
  const program = event.program;
  if (!program || program.mode === 'continuous' || program.mode === 'single') return true;
  return (
    program.mode === 'daily' &&
    Array.isArray(program.sessions) &&
    program.sessions.some(
      (session) =>
        session &&
        !session.cancelled &&
        covers(session, now) &&
        Date.parse(session.startTime) >= Date.parse(event.startTime!) &&
        Date.parse(session.endTime) <= Date.parse(event.endTime!),
    )
  );
}

export function nextLiveBoundary(events: readonly TimedEvent[], now: number) {
  let next = now + 60_000;
  function check(item: TimedEvent) {
    for (const value of [item.startTime, item.endTime]) {
      const time = Date.parse(value ?? '');
      if (time > now && time < next) next = time;
    }
  }
  for (const event of events) {
    if (!isEventPublic(event)) continue;
    check(event);
    if (event.program?.mode === 'daily' && Array.isArray(event.program.sessions))
      for (const s of event.program.sessions) if (s && !s.cancelled) check(s);
  }
  return next;
}
