import {
  canonicalPlanningCity, planningCityKey, planningSessions, sessionEntryClosed, validEventProgram,
  type EventProgram, type PickedEvent, type PlanEvent, type PlanningSession,
} from "../outings/model";
import type { Copy } from "../i18n/translate";
import { getTicketAvailability } from "../checkout/ticketAvailability";
import { venueTime, wallTime } from "./dateTimeValues";
import { shiftCalendarDay, validCalendarDay } from "./discoveryFilters";

export type { EventProgram };
type Session = EventProgram["sessions"][number];
type Tier = { sessionIds?: string[]; ticketsSold?: number };
type Edition = { startTime: string; endTime: string; program?: EventProgram; ticketTypes?: Tier[] };
export const programModes = ["single", "continuous", "daily"] as const;
export const programFields = ["startTime", "endTime", "lastEntryAt"] as const;
const limit = 128;
const day = (value: string) => value.slice(0, 10);
const clock = (value: string) => value.slice(11, 16);
const next = (value: string) => shiftCalendarDay(day(value), 1) + value.slice(10);

export function programDate(opening: string) {
  return validCalendarDay(day(opening)) && clock(opening) < "06:00" ? shiftCalendarDay(day(opening), -1) : day(opening);
}

/** Editor values remain Bucharest wall times until validation, including unsaved drafts. */
export function editableProgram(program?: EventProgram): EventProgram | undefined {
  if (!program) return;
  return { ...program, sessions: program.sessions.map(session => ({
    ...session, startTime: wallTime(session.startTime), endTime: wallTime(session.endTime),
    lastEntryAt: session.lastEntryAt && wallTime(session.lastEntryAt),
  })) };
}

export function programPreview(program: EventProgram, language: string) {
  const dates = new Set(program.sessions.filter(s => !s.cancelled && validCalendarDay(s.date)).map(s => s.date));
  return [...dates].sort().map(date => label(date, language)).join(", ");
}

const dates = {
  ro:new Intl.DateTimeFormat("ro-RO", {day:"numeric",month:"short",timeZone:"UTC"}),
  en:new Intl.DateTimeFormat("en-GB", {day:"numeric",month:"short",timeZone:"UTC"}),
};
function label(value:string, language:string) {
  return validCalendarDay(day(value)) ? dates[language.startsWith("ro")?"ro":"en"].format(new Date(day(value)+"T12:00Z")) : "";
}
export function sessionLabels(row: PlanningSession, language:string) {
  const at = (value:string) => (day(value) === row.date ? "" : label(value,language)+" ") + clock(value);
  return { title:label(row.date,language), hours:at(row.startTime)+" – "+at(row.endTime), cutoff:row.lastEntryAt && at(row.lastEntryAt) };
}

type PublicSchedule = Pick<PlanEvent,"program"|"ticketTypes"|"startTime">;
function sessionInfo(event: PublicSchedule, session: PlanningSession, language:string, copy: Copy, now:Date) {
  const startTime = wallTime(session.startTime), endTime = wallTime(session.endTime);
  const {title,hours,cutoff} = sessionLabels({...session,date:day(startTime),startTime,endTime,lastEntryAt:wallTime(session.lastEntryAt)}, language);
  const covered = (event.ticketTypes ?? []).filter(t => !session.id || t.sessionIds?.includes(session.id));
  const states = covered.map(t => getTicketAvailability(t, now.getTime()));
  const closed = sessionEntryClosed(session,now);
  const status = session.cancelled ? copy("groups.cancelTag") : closed ? copy("groups.gateClosed") :
    !states.length || states.includes("available") ? undefined :
    states.every(state => state === "sold-out") ? copy("groups.soldOutShort") :
    states.includes("sales-not-started") ? copy("groups.saleLater") : copy("groups.saleOver");
  const live = !session.cancelled && Date.parse(session.startTime)<=now.getTime() && Date.parse(session.endTime)>now.getTime();
  const continuation = event.program?.mode==="continuous" && Date.parse(session.startTime)>Date.parse(event.startTime);
  const hint = live ? copy("eventProgram.live",{time:clock(endTime)}) :
    continuation ? copy("eventProgram.continuing",{time:label(endTime,language)+" "+clock(endTime)}) : undefined;
  const night = day(startTime)!==session.date && copy("groups.nightOf",{date:label(session.date,language)});
  const note = [night,hint,!closed && cutoff && copy("eventProgram.cutoff",{time:cutoff}),status].filter(Boolean).join(" · ");
  return {id:session.id, label:title+" · "+hours, note, closed, tickets:covered.map(t=>t.name).join(", ")};
}

export function publicProgram(event: PublicSchedule, language:string, copy:Copy, now=new Date()) {
  if (!event.program || !validEventProgram(event.program)) return [];
  return [...event.program.sessions].sort((a,b)=>Date.parse(a.startTime)-Date.parse(b.startTime))
    .map(session=>sessionInfo(event,session,language,copy,now));
}

export type CatalogEntry = {
  event: PlanEvent;
  choices: (ReturnType<typeof sessionInfo> & {pick:PickedEvent})[];
  readOnly: boolean;
};
/** Keep a single result per edition. Sharing never implies choosing a night. */
export function catalogEntries(events:PlanEvent[], context:{date?:string;city?:string}|undefined, proposing:boolean,
  language:string, copy:Copy, now=new Date()):CatalogEntry[] {
  const entries:CatalogEntry[]=[];
  for (const event of events) {
    if (!proposing) {entries.push({event,choices:[],readOnly:false});continue}
    if (context?.city && planningCityKey(event.city)!==planningCityKey(context.city)) continue;
    const sessions = planningSessions(event,context?.date,now);
    if (!sessions.length && !event.checkProgram) continue;
    const choices = sessions.map(session=>({
      ...sessionInfo(event,session,language,copy,now),
      pick:{...event,outingDate:session.date,sessionId:session.id,sessionStartTime:session.startTime},
    }));
    entries.push({event,choices,readOnly:!canonicalPlanningCity(event.city) || choices.every(c=>c.closed)});
  }
  return entries;
}

export type CatalogRow = CatalogEntry | {advisoryCount:number};
/** Keep session choices visible, including on an older API returning advisory overlaps first. */
export function catalogRows(entries:CatalogEntry[], showAdvisories:boolean):CatalogRow[] {
  const confirmed:CatalogEntry[]=[], advisories:CatalogEntry[]=[];
  for (const entry of entries) {
    if (entry.readOnly && entry.event.checkProgram) advisories.push(entry);
    else confirmed.push(entry);
  }
  if (!advisories.length) return entries;
  return [...confirmed, {advisoryCount:advisories.length}, ...(showAdvisories ? advisories : [])];
}

// Only an explicit organizer choice creates access windows. Leave the final
// calendar day as closing information until the organizer adds another entry.
function seedProgram(mode: EventProgram["mode"], start: string, end: string, newId: () => string): EventProgram {
  const sessions: Session[] = [];
  if (mode === "single") return {mode, sessions};
  if (mode === "daily") {
    // Repeat the venue's opening on each calendar day. The closing date is
    // only another night if there is another opening before the actual end.
    for (let opening=start; opening<end && sessions.length<limit; opening=next(opening)) {
      const closes = clock(end)<=clock(opening) ? next(day(opening)) : day(opening);
      const endTime = closes+"T"+clock(end);
      sessions.push({id:newId(),date:programDate(opening),startTime:opening,endTime});
    }
    return {mode,sessions};
  }
  let date = programDate(start);
  while (sessions.length < limit) {
    const tomorrow = next(date);
    const final = tomorrow >= day(end);
    const startTime = sessions.length === 0 ? start : date + "T06:00";
    const endTime = final ? end : tomorrow + "T06:00";
    if (startTime >= end) break;
    sessions.push({id:newId(), date, startTime, endTime});
    if (final) break;
    date = tomorrow;
  }
  return {mode, sessions};
}

export function programEditor(edition: Edition, newId: () => string) {
  const {startTime, endTime, program, ticketTypes} = edition;
  const sessions = program?.sessions ?? [];
  const ready = !!venueTime(startTime) && !!venueTime(endTime) && startTime < endTime;
  const locked = ticketTypes?.some(t => !!t.ticketsSold) ?? false;
  function update(rows: Session[]): EventProgram {
    return { mode: program?.mode ?? "daily", sessions: rows };
  }
  return {
    ready, locked, sessions,
    needsReview: ready && !program && next(programDate(startTime)) < day(endTime),
    choose(mode: EventProgram["mode"]) {
      if (!ready || locked || mode === program?.mode) return program;
      return seedProgram(mode, startTime, endTime, newId);
    },
    replace(row: Session, patch: Partial<Session>) {
      if (patch.startTime) patch.date = programDate(patch.startTime);
      return update(sessions.map(s => s.id === row.id ? {...s, ...patch} : s));
    },
    canDuplicate: sessions.length < limit,
    duplicate(row: Session) {
      const start = next(row.startTime);
      const shifted = start < endTime && next(row.endTime) <= endTime;
      const copy: Session = { ...row, id:newId(), cancelled:false };
      if (shifted) {
        copy.date = next(row.date);
        copy.startTime = start;
        copy.endTime = next(row.endTime);
        copy.lastEntryAt = row.lastEntryAt && next(row.lastEntryAt);
      }
      return update([...sessions, copy]);
    },
    canRemove(row: Session) {
      return sessions.length > 1 && !ticketTypes?.some(t => t.sessionIds?.includes(row.id) && t.ticketsSold);
    },
    remove(row: Session) { return update(sessions.filter(s => s.id !== row.id)); },
  };
}

export function assignedSessions(tier: Tier, program?: EventProgram) {
  return tier.sessionIds?.filter(id => program?.sessions.some(s => s.id === id));
}
export function toggleSession(tier: Tier, id: string) {
  const selected = tier.sessionIds ?? [];
  return selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id];
}

export function validateProgram(edition: Edition, original?: EventProgram) {
  const {program,startTime,endTime,ticketTypes} = edition;
  const errors: Record<string,string> = {};
  if (!program) return {program,errors};
  const resolved: EventProgram = { ...program, sessions: program.sessions.map(s => {
    const previous = original?.sessions.find(entry => entry.id === s.id);
    const session = { ...s, startTime:venueTime(s.startTime, previous?.startTime), endTime:venueTime(s.endTime, previous?.endTime),
      lastEntryAt:s.lastEntryAt ? venueTime(s.lastEntryAt, previous?.lastEntryAt) : undefined };
    if (!session.startTime || !session.endTime || session.lastEntryAt === "") errors.program = "studioFlow.editor.dst";
    return session;
  }) };
  if (!validEventProgram(resolved) || resolved.sessions.some(s =>
    Date.parse(s.startTime) < Date.parse(startTime) || Date.parse(s.endTime) > Date.parse(endTime))) {
    errors.program ??= "studioFlow.editor.invalidProgram";
  }
  if (program.mode !== "single") ticketTypes?.forEach((tier, i) => {
    const ids = assignedSessions(tier, program);
    if (!ids?.length || ids.length !== tier.sessionIds?.length || new Set(ids).size !== ids.length)
      errors["ticketTypes." + i + ".sessionIds"] = "studioFlow.editor.selectSession";
  });
  return {program:resolved, errors};
}
