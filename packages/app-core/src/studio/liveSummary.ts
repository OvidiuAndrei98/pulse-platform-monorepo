import type { components } from "@packages/api-client/schema";
import { teamAvatar, teamInitials } from "./desktopEvent";
import { studioFreePlaces, type StudioOperations } from "./operations";
import { type loadTeamPreview, type Scan, type SummaryTarget, type summaryModel, teamPreview, timeLabel } from "./summary";
import type { EntryFrame } from "./entryChart";

export type LiveModel = ReturnType<typeof summaryModel>;
type RegistryItem = components["schemas"]["TicketRegistryItem"];
type RegistryQuery = components["schemas"]["TicketRegistryRequest"];
type Preview = Awaited<ReturnType<typeof loadTeamPreview>>;

function sameAdmissionTime(history: string, registry: string) {
  // Scan history uses RFC3339Nano. The registry currently truncates to seconds.
  // Keep the stricter match when the registry also supplies fractions.
  const at = Date.parse(history);
  return Date.parse(registry) === (registry.includes(".") ? at : Math.floor(at / 1000) * 1000);
}

// The history is chronological and identifies the scanner. Only the authorized
// registry can supply a holder label. It pages by ID, so bound the lookup to
// the actual time window and join by credential, never by row position.
export async function latestAdmissions(
  scans: readonly Pick<Scan, "ticketId" | "ticketType" | "validatedAt" | "kind">[],
  lookup: (query: RegistryQuery) => Promise<{ tickets: readonly RegistryItem[] }>,
) {
  const seen = new Set<string>();
  const entries = scans.filter(row => row.ticketId && Number.isFinite(Date.parse(row.validatedAt)))
    .sort((a, b) => Date.parse(b.validatedAt) - Date.parse(a.validatedAt) || a.ticketId.localeCompare(b.ticketId))
    .filter(row => {
      // The API records one successful validation per ticket or invitation.
      if (seen.has(row.ticketId)) return false;
      seen.add(row.ticketId);
      return true;
    }).slice(0, 3);
  if (!entries.length) return [];
  let holders: readonly RegistryItem[] = [];
  try {
    const page = await lookup({
      status: "checked_in", limit: 5, query: "",
      from: entries[entries.length - 1]!.validatedAt,
      until: new Date(Date.parse(entries[0]!.validatedAt) + 1).toISOString(),
    });
    holders = page.tickets;
  } catch {
    // Older servers and restricted registries can still show anonymous admissions.
  }
  return entries.map(row => {
    const holder = holders.find(item => item.ticketId === row.ticketId &&
      (!item.kind || !row.kind || item.kind === row.kind) &&
      item.validatedAt && sameAdmissionTime(row.validatedAt, item.validatedAt))?.holder?.trim();
    const name = holder && !holder.includes("@") ? holder : undefined;
    return {
      id: row.ticketId, ticket: row.ticketType, name, initials: name && teamInitials(name),
      time: timeLabel(row.validatedAt), colors: teamAvatar(row.ticketId),
    };
  });
}
export type Admissions = Awaited<ReturnType<typeof latestAdmissions>>;

export function liveTeam(data: StudioOperations, preview: Preview | undefined, now: number, model: LiveModel) {
  const { avatars, members, links } = teamPreview(data, preview, now);
  const fresh = preview && now >= preview.fetchedAt && now - preview.fetchedAt < 75000;
  const online = fresh ? preview.online : undefined;
  const { copy } = model;
  return {
    avatars: avatars.slice(0, 3).map(person => ({ ...person, online: fresh ? person.online : undefined })),
    people: members == null ? "—" : online == null ? copy.members(members)
      : online + (copy.ro ? " din " : " of ") + members + " online",
    links: links == null ? "—" : links === 0 && fresh && preview?.linkTotal===0 ? (copy.ro?"Fără linkuri":"No links") : links + (fresh && preview.linkTotal != null && preview.linkTotal >= links
      ? (copy.ro ? " din " : " of ") + preview.linkTotal : "") + (copy.ro ? links === 1 ? " activ" : " active" : " active"),
  };
}

export function liveSummary(model: LiveModel, data: StudioOperations, frame: EntryFrame) {
  const tr = (a: string, b: string) => model.copy.ro ? a : b;
  const { count } = frame;
  const period = frame.period === 60_000 ? "15 min" : model.copy.hour;
  const { totalScanned } = data.scans;
  return {
    ...summaryCards(model, data),
    waiting: !frame.available ? tr("Graficul pe intervale fixe nu este disponibil.", "Fixed intervals are unavailable.")
      : totalScanned === 0 ? tr("În așteptarea primei intrări", "Waiting for first guest") : undefined,
    quiet: tr("Nicio intrare în ultimele ", "No check-ins in the last ") + (frame.period === 60_000 ? "15 min" : tr("60 min", "hour")),
    interval: frame.available ? count + tr(" în ", " in ") + period : "—",
    admission: data.scans.totalTickets > 0 && totalScanned != null
      ? Math.round(totalScanned * 100 / data.scans.totalTickets) + tr("% validate", "% checked in")
      : data.scans.totalTickets === 0 ? tr("Fără bilete eligibile", "No eligible tickets") : "—",
    activity: count ? count + tr(" în ", " in ") + period : tr("Nicio intrare în interval", "No entries in this interval"),
  };
}

export function mobileSummaryPhase(state: LiveModel["state"]) {
  if (state.draft || state.cancelled || state.cancellationPending) return;
  if (state.past) return "completed";
  if (state.prepare) return "upcoming";
  if (state.live && state.internal) return "live";
}
export type SummaryPhase = NonNullable<ReturnType<typeof mobileSummaryPhase>>;

function summaryCards(model: LiveModel, data: StudioOperations) {
  const { copy: { ro }, capacity } = model;
  const tr = (a: string, b: string) => ro ? a : b;
  const { invitations } = data.scans;
  const { cloakroom } = data;
  const free = studioFreePlaces(cloakroom);
  const configured = cloakroom.capacity > 0 && cloakroom.zones > 0;
  const segments = configured ? Math.min(50, cloakroom.capacity) : 0;
  const progress = capacity && capacity > 0 && data.totalTicketsSold != null ? Math.min(1, data.totalTicketsSold / capacity) : undefined;
  return {
    progress, percent: progress == null ? "—" : Math.round(progress * 100) + "%",
    fees: tr("Fără taxe de serviciu", "Excl. service fees"),
    invites: invitations?.issued == null || invitations.used == null ? "—" : !invitations.issued ? tr("Nicio invitație", "None sent")
      : invitations.used + tr(" din ", " of ") + invitations.issued + tr(" folosite", " used"),
    create: tr("+ Nouă", "+ New"),
    configured, setup: tr("Configurează", "Set up"),
    segments, filled: Math.round(segments * model.occupancy),
    occupied: "/ " + cloakroom.capacity + tr(" ocupate", " occupied"),
    free: free == null ? "—" : free + tr(free === 1 ? " liber" : " libere", " free"),
  };
}

export function mobileSummary(model: LiveModel, data: StudioOperations, phase: SummaryPhase, readOnly: boolean, pending?: number) {
  const { copy, state, checks, shortcuts } = model;
  const tr = (a: string, b: string) => copy.ro ? a : b;
  const cards = summaryCards(model, data);
  const completed = phase === "completed";
  const upcoming = phase === "upcoming";
  const review = upcoming ? checks.filter(item => !readOnly || item.to !== "edit").map(item => {
    const target: SummaryTarget = !readOnly && item.to === "tickets" ? "editTickets"
      : item.to === "edit" ? "editDetails" : item.to;
    const note = item.to === "offline" && item.done ? tr("Pe acest dispozitiv", "On this device") : item.note;
    return { ...item, target, note, done: item.to === "tickets" ? model.hasTicketTypes : item.done };
  }) : [];
  const ready = review.filter(item => item.done).length;
  const count = data.scans.totalScanned;
  const rows = completed
    ? [...checks.filter(item => item.to !== "scans"), ...shortcuts.filter(item => item.to === "details")]
    : [...shortcuts.filter(item => upcoming && !readOnly && item.to === "promotions"),
       ...(state.internal ? [{ to: "tickets" as const, label: copy.order, note: undefined }] : [])];
  const waiting = pending != null && pending > 0;
  const emptyTeam = data.members === 0 || data.members == null && data.scans.staff === 0 && data.cloakroom.staff === 0;
  const addMember = upcoming && !readOnly && emptyTeam;
  return {
    ...cards, rows, review, completed, upcoming,
    canInvite: !completed && !readOnly && state.internal,
    reviewAction: tr("Verifică", "Review"), collapse: tr("Restrânge", "Collapse"),
    ready: ready + tr(" din ", " of ") + review.length + tr(" gata", " ready"),
    teamTarget: addMember ? "addMember" as const : "team" as const,
    teamAction: addMember ? tr("Adaugă coleg", "Add teammate") : copy.viewTeam,
    places: data.cloakroom.capacity + tr(data.cloakroom.capacity === 1 ? " loc" : " locuri", data.cloakroom.capacity === 1 ? " place" : " places"),
    showAttendance: state.internal && (completed || upcoming && (count > 0 || waiting)),
    attendance: tr("Prezență", "Attendance"),
    attendanceValue: waiting && count === 0 ? "—" : model.metrics[0].value,
    entries: count === 1 ? tr("intrare", "entry") : tr("intrări", "entries"),
    notice: waiting ? tr("Scanări în așteptarea sincronizării", "Scans pending sync") + " · " + pending
      : count === 0 ? tr("Nicio intrare înregistrată", "No entries recorded") : undefined,
  };
}

export const hangerPath = "M10 6a2 2 0 1 1 3.2 1.6L12 8.5V10L2.5 17a1 1 0 0 0 .6 1.8h17.8a1 1 0 0 0 .6-1.8L12 10";
export const revenueCurves = Array.from({ length: 14 }, (_, i) =>
  `M${i * 4} 111 C${60 + i * 2} 94 ${35 + i * 2} 70 ${65 + i * 3} 48 S${88 + i * 4} 11 ${90 + i * 6} -5`);
