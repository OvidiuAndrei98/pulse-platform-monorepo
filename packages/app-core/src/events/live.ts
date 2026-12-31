type Session = { startTime: string; endTime: string; cancelled?: boolean };
export type TimedEvent = {
  startTime?: string;
  endTime?: string;
  status?: string;
  locationDisputed?: boolean;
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
  if (!isEventPublic(event) || event.locationDisputed || !covers(event, now)) return false;
  const program = event.program;
  if (!program) return true;
  const { mode, sessions } = program;
  if (mode === 'single') return sessions === undefined || (Array.isArray(sessions) && !sessions.length);
  if (mode === 'continuous' && sessions === undefined) return true;
  if (
    (mode !== 'daily' && mode !== 'continuous') ||
    !Array.isArray(sessions) ||
    !sessions.length ||
    sessions.length > 128
  )
    return false;
  const start = Date.parse(event.startTime!),
    end = Date.parse(event.endTime!);
  let live = false;
  for (const session of sessions) {
    if (!session || (session.cancelled !== undefined && typeof session.cancelled !== 'boolean')) return false;
    const from = Date.parse(session.startTime),
      until = Date.parse(session.endTime);
    if (!(start <= from && from < until && until <= end)) return false;
    if (!session.cancelled && from <= now && now < until) live = true;
  }
  // Continuous sessions describe access windows. Public opening spans the edition.
  return mode === 'continuous' || live;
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
    if (!isEventPublic(event) || event.locationDisputed) continue;
    check(event);
    if (event.program?.mode === 'daily' && Array.isArray(event.program.sessions))
      for (const s of event.program.sessions) if (s && !s.cancelled) check(s);
  }
  return next;
}
