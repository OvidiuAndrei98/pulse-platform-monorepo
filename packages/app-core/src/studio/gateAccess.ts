/** Scanner links are event-scoped. History never needs the secret URL. */
export type GateEntry = {
  id: string;
  label: string;
  startsAt: string;
  endsAt: string;
  revokedAt?: string | null;
};

export const gateNameLimit = 80;
export const gateHistoryLimit = 5;

export function gateState(entry: GateEntry, now: number) {
  if (entry.revokedAt) return "gateRevoked";
  if (Date.parse(entry.endsAt) <= now) return "gatePast";
  return Date.parse(entry.startsAt) > now ? "gateScheduled" : "gateActive";
}

/** Use the same device-local clock as the date and time controls. */
export function gateTime(language: string, value: string, end?: string, eventClock=false) {
  const locale = language.startsWith("ro") ? "ro-RO" : "en-GB";
  const first = new Date(value);
  const last = end ? new Date(end) : null;
  const year = new Date().getFullYear();
  const showYear = first.getFullYear() !== year || (last && last.getFullYear() !== year);
  const format = (date: Date, showDay: boolean) => date.toLocaleString(locale, {
    ...(eventClock && {timeZone:"Europe/Bucharest"}),
    ...(showDay ? { day: "numeric", month: "short" } as const : {}),
    year: showDay && showYear ? "numeric" : undefined,
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const start = format(first, true);
  const day = (d:Date) => eventClock ? d.toLocaleDateString("en-GB",{timeZone:"Europe/Bucharest"}) : d.toDateString();
  return last ? start + " – " + format(last, day(first) !== day(last)) : start;
}
