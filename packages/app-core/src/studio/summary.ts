import type { components } from "@packages/api-client/schema";
import { studioEdition, studioOverview } from "./flow";
import { studioScanChart, type StudioOperations } from "./operations";
import { teamAvatar, teamInitials, teamPeople, teamPresence, type Assignment } from "./desktopEvent";
import type { GateEntry } from "./gateAccess";

export type Scan = components["schemas"]["ValidationScanHistoryItem"];
type Event = Parameters<typeof studioEdition>[0] & Parameters<typeof studioOverview>[0] & {
  title: string; locationName?: string | null; city?: string | null;
};
export type Destination = "tickets" | "guests" | "team" | "links" | "wardrobe" | "scanner" | "scans" |
  "offline" | "edit" | "promotions" | "finance" | "duplicate" | "details";

export type SummaryTarget = Destination | "editDetails" | "editTickets" | "addMember";

type TeamSources = {
  entry(): Promise<readonly { id: string; username: string; email: string; online?: boolean }[]>;
  desk(): Promise<{ eventId: string; canManage: boolean; staff: readonly { id: string; name: string; online?: boolean }[] }>;
  links(): Promise<readonly GateEntry[]>;
};

// Keep the preview independent of the 15-second chart refresh. Changes to
// either assignment count should refresh the people, even if the total is flat.
export function teamPreviewKey(data: StudioOperations, owner: string, internal: boolean, presence = false) {
  return [owner, data.eventId, internal, data.scans.staff, data.cloakroom.staff,
    data.members, data.scans.links == null,
    presence && (data.scans.staff || data.cloakroom.staff || internal) ? Math.floor(Date.parse(data.asOf) / 60000) : ""].join(":");
}

export async function loadTeamPreview(data: StudioOperations, owner: string, internal: boolean, source: TeamSources, includeLinks = false) {
  const [entry, desk, links] = await Promise.allSettled([
    internal && data.scans.staff !== 0 ? source.entry() : [],
    data.cloakroom.staff !== 0 ? source.desk().then(result => {
      if (!result.canManage || result.eventId !== data.eventId) throw new Error("INVALID_DESK");
      return result.staff ?? [];
    }) : [],
    internal && (includeLinks || data.scans.links == null) ? source.links() : [],
  ]);
  const assignments: Assignment[] = [];
  if (entry.status === "fulfilled") {
    for (const p of entry.value ?? []) assignments.push({ id: p.id, name: p.username || p.email, role: "entry", online: p.online });
  }
  if (desk.status === "fulfilled") {
    for (const p of desk.value) assignments.push({ id: p.id, name: p.name, role: "desk", online: p.online });
  }
  const people = teamPeople(assignments.filter(p => p.id !== owner), "all", "");
  const assigned = (role: Assignment["role"]) =>
    people.filter(p => p.assignments.some(a => a.role === role)).length;
  // The directory may still list inactive accounts. Only show initials
  // when the unique assignments match the authorized active counts.
  const complete = entry.status === "fulfilled" && desk.status === "fulfilled" &&
    (!internal || assigned("entry") === data.scans.staff) &&
    assigned("desk") === data.cloakroom.staff &&
    (data.members == null || data.members === people.length);
  // Only keep presentation data in the summary cache. Never retain the
  // wardrobe inventory, email addresses or scanner URLs in this query.
  const presence = complete ? people.map(p => teamPresence(p.assignments)) : [];
  return {
    fetchedAt: Date.now(),
    online: presence.length && presence.every(value => value != null) ? presence.filter(Boolean).length : undefined,
    avatars: (complete ? people.slice(0, 5) : []).map((p, index) => ({
      online: presence[index],
      initials: teamInitials(p.name), ...teamAvatar(p.id),
    })),
    members: complete ? people.length : undefined,
    linkTotal: includeLinks && links.status === "fulfilled" ? links.value?.length : undefined,
    expirations: links.status === "fulfilled"
      ? (links.value ?? []).filter(link => !link.revokedAt).map(link => Date.parse(link.endsAt))
      : undefined,
  };
}

export function teamPreview(data: StudioOperations | undefined, preview: Awaited<ReturnType<typeof loadTeamPreview>> | undefined, now: number) {
  const singleRole = data && (data.scans.staff === 0 || data.cloakroom.staff === 0)
    ? data.scans.staff + data.cloakroom.staff : undefined;
  return {
    avatars: preview?.avatars ?? [],
    members: data?.members ?? singleRole ?? preview?.members,
    links: data?.scans.links ?? preview?.expirations?.filter(end => end > now).length,
  };
}

export function summaryCopy(language: string) {
  const ro = language.startsWith("ro");
  const tr = (a: string,b: string) => ro ? a : b;
  return {
    ro, events: tr("Evenimente","Events"), summary: tr("Rezumat","Summary"),
    admissions: tr("Activitate intrări","Entry activity"), history: tr("Istoric intrări","Entry history"),
    guests: tr("Invitații și reduceri","Invitations and discounts"), tickets: tr("Bilete și comenzi","Tickets and orders"),
    latest: tr("Ultimele intrări","Latest entries"), past: tr("Vezi istoricul","View history"),
    chart: tr("Ritm de intrare","Admission rate"), hour: tr("1 oră","1 hour"),
    series: (minutes: number) => (minutes === 1
      ? tr("Intrări pe minut", "Entries per minute")
      : tr("Intrări la " + String(minutes).replace(".", ",") + " minute", "Entries every " + minutes + " minutes")
    ) + tr(" · zona de acces"," · entrance"),
    empty: tr("Nu există intrări încă.","No entries yet."), open: tr("Deschide","Open"),
    team: tr("Echipă și acces","Team and access"), viewTeam: tr("Vezi echipa","View team"),
    members: (count:number) => count + (count === 1 ? tr(" membru"," member") : tr(" membri"," members")),
    links: tr("Linkuri temporare","Temporary links"), scanOnly: tr("Doar pentru scanare","Scanning only"),
    wardrobe: tr("Garderobă","Cloakroom"), free: tr("locuri libere","free places"), occupied: tr("ocupate","occupied"),
    quick: tr("Acțiuni rapide","Quick actions"), invite: tr("Invitații noi","New invitations"),
    order: tr("Caută o comandă","Find an order"), prepare: tr("Pregătire acces","Prepare entry"),
    statistics: tr("Statistici de acces","Entry statistics"),
    staff: tr("Personal alocat","Assigned staff"), offline: tr("Acces offline","Offline access"),
    search: tr("Caută bilet","Find ticket"), recent: tr("Comenzi recente","Recent orders"),
    ordersQuery: tr("Caută o comandă","Search orders"), invites: tr("Invitații","Invitations"),
    buyer: tr("Cumpărător","Buyer"), orderId: tr("Comandă","Order"), quantity: tr("Bilete","Tickets"),
    status: tr("Stare","Status"), participants: tr("Participanți","Participants"),
    noOrders: tr("Nu există comenzi.","No orders."), edit: tr("Editează","Edit"), next: tr("Mai multe","More"),
    ready: tr("Gata","Ready"), filters: tr("Filtre","Filters"), error: tr("Reîncearcă","Retry"),
  };
}

export function summaryModel(event:Event, now:number, language:string, data?:StudioOperations, prepared?:boolean) {
  const copy = summaryCopy(language);
  const { ro } = copy;
  const tr = (a:string,b:string) => ro ? a : b;
  const format = new Intl.NumberFormat(ro ? "ro-RO" : "en-GB", { maximumFractionDigits:2 });
  const n = (value?:number|null) => value == null ? "—" : format.format(value);
  const state = studioEdition(event, now);
  const {live, archive, draft, internal} = state;
  const {sold, capacity, eligible, revenue, scanned, free} = studioOverview(event, data);
  const invitations = data?.scans.invitations;
  const date = new Date(event.startTime);
  const stamp = Number.isFinite(date.getTime()) ? date.toLocaleDateString(ro ? "ro-RO" : "en-GB", {
    timeZone:"Europe/Bucharest",day:"numeric",month:"short",
  }) + " · " + timeLabel(event.startTime) : "";
  const venue = [event.locationName, event.city].filter(Boolean).join(" · ");
  const ratio = (value?:number,total?:number) => total && value != null ? Math.min(1, value / total) : 0;
  const delta = data ? studioScanChart(data).total : undefined;
  type Metric = { label: string; value: string; unit: string; hint: string; good?: boolean };
  const metrics: [Metric, Metric, Metric, Metric] = [
    {label:tr("Intrări","Entries"),value:n(scanned),unit:"/ "+n(eligible),good:live && !!data,
      hint:live ? delta == null ? "—" : "+"+n(delta)+tr(" în ultimele 15 min"," in the last 15 min")
        : archive ? tr("Acces încheiat","Access closed") : tr("Accesul nu a început","Not open yet")},
    {label:tr("Bilete vândute","Tickets sold"),value:n(sold),unit:"/ "+n(capacity),
      hint:capacity && sold != null ? Math.round(100*ratio(sold,capacity))+tr("% din capacitate","% of capacity") : "—"},
    {label:tr("Venit bilete","Ticket revenue"),value:n(revenue),unit:ro?"lei":"RON",
      hint:tr("Fără taxe de serviciu","Excludes service fees")},
    {label:copy.invites,value:n(invitations?.used),unit:"/ "+n(invitations?.issued),
      hint:archive ? tr("Invitații folosite","Invitations used") : invitations ? n(invitations.issued-invitations.used)+tr(" nefolosite"," unused") : "—"},
  ];
  const actions: {to:Destination; label:string}[] = [];
  if (state.canScan) actions.push({to:"scanner",label:tr("Scanează bilete","Scan tickets")});
  if (live) actions.push({to:"wardrobe",label:copy.wardrobe});
  if (archive) actions.push({to:"finance",label:tr("Raport final","Final report")});
  if (state.canUseTemplate) actions.push({to:"duplicate",label:tr("Duplică","Duplicate")});
  if (state.canPrepare) actions.push({to:"scans",label:tr("Pregătește accesul","Prepare entry")});
  if (state.editable && !live) actions.push({to:"edit",label:draft ? tr("Continuă editarea","Continue editing") : copy.edit});
  type Item = { to:Destination; label:string; done?:boolean; note?:string };
  const checks:Item[] = [];
  if (archive) {
    if (internal) checks.push({to:"scans",label:copy.history,note:n(scanned)});
    checks.push({to:"wardrobe",label:tr("Obiecte neridicate","Unclaimed items"),note:n(data?.cloakroom.storedItems)});
    if (internal) checks.push({to:"tickets",label:tr("Toate comenzile","All orders")});
  } else {
    checks.push({to:"edit",label:tr("Detalii eveniment","Event details"),done:!draft});
    if (internal && !draft) checks.push({to:"tickets",label:tr("Bilete configurate","Tickets configured"),done:!!capacity});
    if (state.prepare) checks.push({to:"team",label:tr("Echipă alocată","Team assigned"),done:!!(data?.members ?? (data?.scans.staff || data?.cloakroom.staff))},
      {to:"wardrobe",label:tr("Configurează garderoba","Configure cloakroom"),done:!!data?.cloakroom.zones});
    if (state.canPrepare) checks.push({to:"offline",label:copy.offline,done:!!prepared});
  }
  const shortcuts:Item[] = [{to:archive?"details":"edit",label:archive?tr("Vezi detalii","View details"):tr("Detalii și artiști","Details and artists")}];
  if (internal) shortcuts.push({to:"guests",label:copy.guests});
  if (state.promote) shortcuts.push({to:"promotions",label:tr("Promovează","Promote")});
  if (state.prepare) shortcuts.push({to:"team",label:copy.team});
  return { copy, state, actions, checks, shortcuts, stamp, venue, metrics, capacity,
    hasTicketTypes: !!event.ticketTypes?.length,
    subtitle:live?tr("Acces deschis","Doors open"):archive?tr("Raport final","Final report"):draft?tr("În pregătire","In preparation"):tr("Înainte de deschidere","Before opening"),
    heading:live?tr("În seara asta","Tonight"):archive?tr("Rezultatul evenimentului","Event results"):draft?tr("Finalizare eveniment","Finish event"):tr("Pregătiri","Preparations"),
    checklist:archive?tr("După eveniment","After the event"):tr("Înainte de deschidere","Before opening"),
    eventLabel:tr("Eveniment","Event"), free:n(free), occupied:n(data?.cloakroom.occupied),
    occupancy:ratio(data?.cloakroom.occupied,data?.cloakroom.capacity),
    members:data?.members, links:n(data?.scans.links),
  };
}

const studioTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" });
export function timeLabel(iso:string|number) {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? studioTime.format(date) : "—";
}

function validSeries(series: number[] | undefined, size: number) {
  return Array.isArray(series) && series.length === size && series.every(n => Number.isSafeInteger(n) && n >= 0)
    ? series : undefined;
}

export function entrySeries(data:StudioOperations, hour:boolean) {
  const series = validSeries(data.scans.hour, 24) ?? validSeries(data.summaryHour, 15);
  const hasHour = !!series;
  const full = hour && hasHour;
  const values = hour && series ? series : data.scans.minutes;
  const bucketMinutes = full ? 60 / values.length : 1;
  const times = (full ? [60,45,30,15,0] : [15,10,5,0]).map(m => timeLabel(Date.parse(data.asOf)-60000*m));
  return { full, hasHour, values, bucketMinutes, times };
}

export function entryCurve(data:StudioOperations, hour:boolean) {
  const series = entrySeries(data, hour);
  const { values } = series;
  const peak = Math.max(4,Math.ceil(Math.max(...values)/4)*4);
  const points = values.map((value,i) => [i * 520/(values.length-1),160-value/peak*150] as const);
  const path = points.reduce((path,[x,y],i) => {
    if (!i) return "M0 "+y;
    const [prev,py] = points[i-1]!;
    const mid = (x+prev)/2;
    return path+" C"+mid+" "+py+" "+mid+" "+y+" "+x+" "+y;
  },"");
  return {path,fill:path+" L520 160 H0 Z", ...series, ticks:[4,3,2,1,0].map(v=>v*peak/4)};
}
