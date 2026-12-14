import { normalizeStudioSearch, type StudioFilterGroup } from "./filters";
import { gateState, type GateEntry } from "./gateAccess";
import { guestPage } from "./guestLists";

export const eventSections = ["summary", "tickets", "guests", "lineup", "updates", "social"] as const;
export type EventSection = (typeof eventSections)[number];

export function compactTicketId(id: string) {
  return id.length > 16 ? id.slice(0, 6) + "…" + id.slice(-8) : id;
}

export function availableSections(state: { internal: boolean; draft: boolean }) {
  return eventSections.filter(
    (section) =>
      (state.internal || (section !== "tickets" && section !== "guests")) &&
      (!state.draft || (section !== "social" && section !== "updates" && section !== "tickets")),
  );
}

export type TeamRole = "entry" | "desk";
export function toggleTeamRole(selected: TeamRole[], role: TeamRole) {
  return selected.includes(role) ? selected.filter(value => value !== role) : [...selected, role];
}

export type Assignment = { id: string; name: string; role: TeamRole; supervisor?: boolean; online?: boolean };
export type TeamFilter = TeamRole | "both" | "all";

export function teamPeople(rows: readonly Assignment[], filter: TeamFilter, query: string) {
  // Scanner and cloakroom both return the account id. Never merge by display name.
  const people = new Map<string, { id: string; name: string; assignments: Assignment[] }>();
  for (const assignment of rows) {
    const { id, name } = assignment;
    const person = people.get(id) ?? { id, name, assignments: [] as Assignment[] };
    if (!person.assignments.some((item) => item.role === assignment.role)) person.assignments.push(assignment);
    people.set(id, person);
  }
  const q = normalizeStudioSearch(query);
  return [...people.values()].filter(
    ({ assignments }) =>
      (filter === "all" ||
        (filter === "both" ? assignments.length === 2 : assignments.some((item) => item.role === filter))) &&
      (!q || assignments.some((item) => normalizeStudioSearch(item.name).includes(q))),
  );
}

const avatarColors = [
  ["#412032", "#ffadc3"], ["#233244", "#99cffc"], ["#35263f", "#dab2ff"], ["#193b38", "#85e0c1"],
] as const;

export function teamAvatar(id: string) {
  let index = 0;
  for (const char of id) index = (index * 31 + char.charCodeAt(0)) >>> 0;
  const [backgroundColor, color] = avatarColors[index % avatarColors.length] ?? avatarColors[0];
  return { backgroundColor, color };
}

export function teamDirectory(members: readonly Assignment[], links: readonly GateEntry[], history: boolean,
  query: string, value: string, index: number, now: number) {
  const role = value === "entry" || value === "desk" || value === "both" ? value : "all";
  const term = normalizeStudioSearch(query);
  const items = history
    ? links.filter(item => (!value || gateState(item, now) === value) && normalizeStudioSearch(item.label).includes(term))
    : teamPeople(members, role, query);
  return guestPage<GateEntry | ReturnType<typeof teamPeople>[number]>(items, index, 5);
}

export function directoryFilters(history: boolean, ro: boolean, wardrobe: string): [StudioFilterGroup] {
  const ui = desktopCopy(ro);
  const options = history ? [
    { value: "gateActive", label: "Active" },
    { value: "gateScheduled", label: ro ? "Programate" : "Scheduled" },
    { value: "gatePast", label: ro ? "Expirate" : "Expired" },
    { value: "gateRevoked", label: ro ? "Revocate" : "Revoked" },
  ] : [
    { value: "entry", label: ui.scanAccess },
    { value: "desk", label: wardrobe },
    { value: "both", label: ui.both },
  ];
  return [{ key: "access", label: history ? ui.status : ui.role, options: [
    { value: "", label: ro ? "Toate" : "All" }, ...options,
  ] }];
}

// A missing presence signal must not be presented as offline.
export function teamPresence(assignments: readonly Assignment[]) {
  if (assignments.some(item => item.online)) return true;
  return assignments.length && assignments.every(item => item.online === false) ? false : undefined;
}

export function directoryPresence(assignments: readonly Assignment[]) {
  const online = teamPresence(assignments);
  if (online === undefined) return { state: "unknown", label: "teamUnknown" } as const;
  return online ? { state: "active", label: "teamActive" } as const :
    { state: "offline", label: "teamOffline" } as const;
}

export function teamInitials(name: string) {
  const [account] = name.trim().split("@");
  const parts = (account || name).split(/[.\s_-]+/).filter(Boolean);
  return (parts.length > 1
    ? parts.slice(0, 2).map(part => Array.from(part)[0]).join("")
    : Array.from(account || name).slice(0, 2).join("")).toUpperCase();
}

// Read the current event's assignments again on every refresh, even if the
// member was opened from a filtered list showing just one of their roles.
export function teamMemberAccess(rows: readonly Assignment[], id: string, selected?: Assignment) {
  const [person] = teamPeople(rows.filter(row => row.id === id), "all", "");
  if (!person) return;
  const roles = person.assignments.map(item => ({
    item,
    title: item.role === "entry" ? "scans" : "wardrobe",
    subtitle: item.role === "entry" ? "entryRole" : item.supervisor ? "deskLead" : "deskRole",
  } as const));
  const pending = roles.find(({ item }) => item.id === selected?.id && item.role === selected.role &&
    item.supervisor === selected.supervisor);
  return { name: person.name, initials: teamInitials(person.name), roles, pending };
}

export function desktopCopy(ro: boolean) {
  return ro
    ? {
        summary: "Rezumat",
        tickets: "Bilete",
        guests: "Invitații și coduri",
        lineup: "Lineup",
        updates: "Actualizări",
        social: "Impact social",
        events: "Evenimente",
        venue: "La eveniment",
        before: "Înainte de deschidere",
        details: "Detalii eveniment",
        gate: "Acces temporar",
        live: "Live acum",
        runningOrder: "Program",
        editLineup: "Editează lineup",
        noLineup: "Nu ai adăugat artiști.",
        search: "Caută după nume sau ID",
        ticket: "ID bilet",
        guest: "Participant",
        type: "Tip bilet",
        ticketTypes: "Tipuri de bilete",
        price: "Preț",
        sold: "Vândute",
        list: "Lista biletelor",
        checked: "Validat",
        unused: "Neutilizat",
        status: "Stare",
        station: "Post",
        team: "Echipă",
        both: "Ambele",
        role: "Acces",
        teammate: "Membru",
        roles: "Toate rolurile",
        teamSearch: "Caută membru",
        addMember: "Adaugă",
        linkSearch: "Caută intrarea",
        newLink: "Link nou",
        scanAccess: "Scanare",
        teamEvent: "Eveniment",
        entrance: "Intrare",
        interval: "Interval",
        permission: "Permisiune",
        of: "din",
        assigned: "Alocați",
        eventAccess: "Acces la eveniment",
        noResults: "Niciun rezultat",
        more: "Mai multe acțiuni",
        cancel: "Anulează",
        discard: "Renunți la modificările nesalvate?",
        apply: "Aplică",
        reset: "Resetează",
        attribution: "Atribuire",
        included: "Inclus în venitul din bilete",
        primary: "Plată bilet",
        partial: "Accesul la scanare a fost acordat. Încearcă din nou doar pentru garderobă.",
        noStatus: "Starea online nu este disponibilă",
        noDetails: "Date indisponibile",
      }
    : {
        summary: "Summary",
        tickets: "Tickets",
        guests: "Guests & codes",
        lineup: "Lineup",
        updates: "Updates",
        social: "Social impact",
        events: "Events",
        venue: "At the venue",
        before: "Before doors open",
        details: "Event details",
        gate: "Gate link",
        live: "Live now",
        runningOrder: "Running order",
        editLineup: "Edit lineup",
        noLineup: "No artists added yet.",
        search: "Search name or ticket ID",
        ticket: "Ticket ID",
        guest: "Guest",
        type: "Ticket type",
        ticketTypes: "Ticket types",
        price: "Price",
        sold: "Sold",
        list: "Ticket list",
        checked: "Checked in",
        unused: "Not used",
        status: "Status",
        station: "Station",
        team: "Team",
        both: "Both",
        role: "Access",
        teammate: "Teammate",
        roles: "All roles",
        teamSearch: "Search members",
        addMember: "Add",
        linkSearch: "Search entrance",
        newLink: "New link",
        scanAccess: "Scanning",
        teamEvent: "Event",
        entrance: "Entrance",
        interval: "Period",
        permission: "Permission",
        of: "of",
        assigned: "Assigned",
        eventAccess: "Event access",
        noResults: "No results",
        more: "More actions",
        cancel: "Cancel",
        discard: "Discard unsaved changes?",
        apply: "Apply",
        reset: "Reset",
        attribution: "Attribution",
        included: "Included in ticket revenue",
        primary: "Paid ticket",
        partial: "Ticket scan access was granted. Retry only the cloakroom assignment.",
        noStatus: "Online status not available",
        noDetails: "Data unavailable",
      };
}
