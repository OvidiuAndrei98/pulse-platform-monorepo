import type { components } from "@packages/api-client/schema";
import { gateState, type GateEntry } from "./gateAccess";
import { teamPresence, type Assignment, teamAvatar, teamInitials } from "./desktopEvent";
import type { studioEdition } from "./flow";
import { availableSections } from "./desktopEvent";
import { timeLabel } from "./summary";

type State = ReturnType<typeof studioEdition>;
export type PhoneTab = "summary" | "tickets" | "entries";
export type PhonePage = PhoneTab | "details" | "lineup" | "updates" | "social" | "method" | "guests" |
  "codes" | "new-invite" | "types" | "cancellation" | "checked" | "find" | "orders";

export function phoneTabs(state: State, ro: boolean) {
  const tabs: { value: PhoneTab; label: string }[] = [{value: "summary", label: ro ? "Rezumat" : "Overview"}];
  if (state.showSales) tabs.push({value: "tickets", label: ro ? "Vânzări" : "Sales"});
  if (state.canInspectTickets || state.canPrepare) tabs.push({value: "entries", label: ro ? "Intrări" : "Entries"});
  return tabs;
}

export function phonePage(state: State, section?: string | null, view?: string | null): PhonePage {
  const key = view || section;
  const allowed = availableSections(state);
  switch (key) {
    case "overview": case "details": return "details";
    case "lineup": return "lineup";
    case "invitations": case "mTickets": return state.internal ? "guests" : "summary";
    case "mPromo": return state.internal ? "codes" : "summary";
    case "guests": case "codes": case "new-invite": return state.internal ? key : "summary";
    case "updates": return allowed.includes("updates") ? key : "summary";
    case "method": case "social": return allowed.includes("social") ? key : "summary";
    case "cancellation": return !state.draft ? key : "summary";
    case "orders": case "types": case "tickets": return state.showSales ? key : "summary";
    case "checked": case "find": case "entries": return state.canInspectTickets || state.canPrepare ? key : "summary";
    default: return "summary";
  }
}

export function phoneTab(page: PhonePage): PhoneTab | undefined {
  if (page === "summary") return page;
  if (page === "tickets" || page === "orders") return "tickets";
  if (page === "entries" || page === "checked" || page === "find") return "entries";
}

export function phoneParent(page: PhonePage): PhonePage {
  switch (page) {
    case "social": case "cancellation": return "details";
    case "method": return "social";
    case "guests": case "codes": case "types": return "tickets";
    default: return "summary";
  }
}

export function phoneCopy(ro: boolean) {
  const tr = (a: string, b: string) => ro ? a : b;
  return {
    details: tr("Detalii eveniment","Event details"), lineup: tr("Program","Lineup"),
    updates: tr("Noutăți","Updates"), social: tr("Impact social","Social impact"),
    tickets: tr("Tipuri de bilete","Ticket types"), guests: tr("Invitații","Invitations"),
    codes: tr("Reduceri","Discounts"), team: tr("Echipă și acces","Team & access"),
    links: tr("Linkuri de scanare","Scan links"), offline: tr("Acces offline","Offline access"),
    ready: tr("Pregătit","Ready"), prepare: tr("Pregătește acest dispozitiv","Set up on this device"),
    pending: tr("De sincronizat","Pending sync"), all: tr("Vezi toate","View all"),
    local:tr("Ora Bucureștiului","Bucharest time"), searchAll:tr("Caută în toate","Search all"),
    statistics: tr("Statistici","Statistics"), entries:tr("Intrări","Entries"), refresh:tr("Reîncarcă","Refresh"),
    entry:tr("Detalii intrare","Entry details"), more:tr("Vezi toți artiștii","View all artists"),
    copy:tr("Copiază cod","Copy code"), copied:tr("Copiat","Copied"),
    reason:tr("Motiv trimis","Submitted reason"), review:tr("Nota evaluatorului","Review note"),
    nameRequired:tr("Scrie numele listei pentru a continua.","Enter a list name to continue."),
    noTickets:tr("Niciun bilet eligibil","No eligible tickets"),
    noTicketsHelp:tr("Biletele și invitațiile vor apărea aici după emitere.","Tickets and invitations will appear here once issued."),
    availableTickets:tr("Bilete eligibile","Eligible tickets"), savedTickets:tr("Salvate pe telefon","Saved on this device"),
    activeLinks:tr("Linkuri active","Active links"), previousLinks:tr("Linkuri anterioare","Previous links"), scheduledLinks:tr("Linkuri programate","Scheduled links"),
    fees:tr("Fără taxe de serviciu","Excl. service fees"),
    verifying:tr("Verificăm starea cererii","Checking request status"),
    progress:(step:number)=>tr("Pasul "+step+" din 2","Step "+step+" of 2"),
    declined:tr("Cerere respinsă","Request declined"), nextSteps:tr("Ce urmează","What happens next"),
    backEvent:tr("Înapoi la eveniment","Back to event"), change:tr("Modifică","Edit"),
    minimum:tr("Minimum 10 caractere","At least 10 characters"),
    sold:(count:number)=>tr(count===1?"1 bilet vândut":count+" bilete vândute",count===1?"1 ticket sold":count+" tickets sold"),
    again:tr("Solicită din nou","Request again"), replace:tr("Înlocuiește","Replace"),
    global:tr("Toate evenimentele","Across all events"), here:tr("La acest eveniment","At this event"),
    retry:tr("Reîncearcă încărcarea","Retry upload"), upload:tr("Încărcarea fotografiei a eșuat","Photo upload failed"),
    invalid:tr("Alege o imagine JPEG, PNG sau WebP de maximum 2 MB.","Choose a JPEG, PNG or WebP up to 2 MB."),
    linkError:tr("Folosește un link HTTPS fără date de autentificare.","Use an HTTPS link without credentials."),
    discard:tr("Renunți la modificări?","Discard changes?"),
  };
}

// A public reference is presentation only. Operations always receive the complete ID.
export function shortReference(id: string, ids: readonly string[] = []) {
  const clean = (key: string) => key.replace(/-/g,"").toUpperCase();
  const key = clean(id);
  let length = 4;
  while (length < key.length && ids.some(other => other !== id && clean(other).endsWith(key.slice(-length)))) length += 2;
  return key.slice(-length);
}

export function runningOrder<T extends {performanceTime?: string | null}>(rows: readonly T[], start: string) {
  if (!Number.isFinite(Date.parse(start))) return rows;
  const minutes = (s?:string|null) => {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(s?.trim() ?? "");
    return m && +m[1]! < 24 && +m[2]! < 60 ? +m[1]! * 60 + +m[2]! : undefined;
  };
  const origin = minutes(timeLabel(start));
  if (origin == null || rows.some(row => minutes(row.performanceTime) == null)) return rows;
  const offset = (row:T) => (minutes(row.performanceTime)! - origin + 1440) % 1440;
  return [...rows].sort((a,b) => offset(a) - offset(b));
}

export function cancellationInput(reason: string, evidence: string) {
  const count = Array.from(reason.trim()).length;
  const link = evidence.trim();
  let secure = !link;
  if (link && /^https:\/\/[^/]/i.test(link) && !/\s|\\/.test(link) && Array.from(link).length <= 2048) {
    try {
      const url = new URL(link);
      secure = !!url.hostname && !url.username && !url.password && !link.split("/")[2]?.includes("@");
    } catch { secure = false; }
  }
  return {count, secure, valid: count >= 10 && count <= 4000 && secure};
}

export function entryRow(row:components["schemas"]["TicketRegistryItem"],ro:boolean) {
  const holder = !row.holder?.includes("@") && row.holder?.trim();
  const name = holder || row.ticketType;
  const colors = teamAvatar(row.ticketId);
  const initials = holder ? teamInitials(name) : "";
  const time = row.validatedAt ? timeLabel(row.validatedAt) : ro ? "Nefolosit" : "Unused";
  const detail = [row.kind==="invitation" ? (ro?"Invitație":"Invitation") : undefined,holder ? row.ticketType : undefined, shortReference(row.ticketId)].filter(Boolean).join(" · ");
  const date = row.validatedAt && new Date(row.validatedAt).toLocaleString(ro?"ro-RO":"en-GB",{timeZone:"Europe/Bucharest"});
  return { name, initials, colors, time, detail, date };
}

export function countLabel(label:string,id:string,totals?:{totalScanned:number;totalTickets:number}) {
  if (!totals) return label;
  const {totalTickets,totalScanned} = totals;
  return label+" "+(id==="checked_in"?totalScanned:id==="unused"?Math.max(0,totalTickets-totalScanned):totalTickets);
}

export function gateLabel(link:Pick<GateEntry,"id"|"label">,links:readonly GateEntry[] = []) {
  return link.label+" · "+shortReference(link.id,links.map(item=>item.id));
}

export function teamStatus(members:readonly Assignment[],links:readonly GateEntry[]|undefined,now:number) {
  const groups = new Map<string, Assignment[]>();
  for (const assignment of members) {
    const group=groups.get(assignment.id)??[];
    group.push(assignment);
    groups.set(assignment.id,group);
  }
  const states=Array.from(groups.values(),teamPresence);
  const known=states.every(p=>p!=null);
  return {
    members:known ? states.filter(Boolean).length+" / "+groups.size+" online" : String(groups.size),
    links:links && links.filter(row=>gateState(row,now)==="gateActive").length+" / "+links.length+" active",
  };
}

export function linkGroup(link:GateEntry,now:number) {
  const phase=gateState(link,now);
  return phase==="gateActive" ? "activeLinks" : phase==="gateScheduled" ? "scheduledLinks" : "previousLinks";
}

export function phoneLinks(rows:readonly GateEntry[],now:number) {
  const order={activeLinks:0,scheduledLinks:1,previousLinks:2};
  return [...rows].sort((a,b)=>order[linkGroup(a,now)]-order[linkGroup(b,now)]);
}
