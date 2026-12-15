import type { Overview, WardrobeStore, Zone } from "./model";

type ZoneInput = Pick<Zone, "name" | "prefix" | "kind" | "enabled"> & { capacity: string };
type StaffInput = { email: string; role: Overview["staff"][number]["role"] };
export type WardrobeSetupDraft = {
  version: 1;
  step: 0 | 1 | 2;
  zones: ZoneInput[];
  staff: StaffInput[];
};

export function newWardrobeZone(prefix = ""): ZoneInput {
  return { name: "", prefix, kind: "any", capacity: "", enabled: true };
}
export function emptyWardrobeSetup(): WardrobeSetupDraft {
  return { version: 1, step: 0, zones: [newWardrobeZone("A")], staff: [] };
}
export function wardrobeSetupStoragePrefix(account: string) {
  return `spottr.wardrobe.setup.v1:${account}:`;
}

export function readWardrobeSetupDraft(raw: string | null): WardrobeSetupDraft {
  if (!raw) return emptyWardrobeSetup();
  try {
    const data = JSON.parse(raw) as WardrobeSetupDraft;
    if (data.version === 1 && [0, 1, 2].includes(data.step) &&
      Array.isArray(data.zones) && data.zones.length >= 1 && data.zones.length <= 20 &&
      data.zones.every(zone => zone && typeof zone.name === "string" &&
        typeof zone.prefix === "string" && typeof zone.capacity === "string" &&
        typeof zone.enabled === "boolean" && ["any", "coat", "bag"].includes(zone.kind)) &&
      Array.isArray(data.staff) && data.staff.every(member => member &&
        typeof member.email === "string" && ["operator", "supervisor"].includes(member.role))) return data;
  } catch {
    // A malformed draft cannot replace the event's server configuration.
  }
  return emptyWardrobeSetup();
}

export function wardrobeZoneIssues(zone: ZoneInput, zones: ZoneInput[]) {
  const prefix = zone.prefix.trim().toUpperCase();
  return {
    name: !zone.name.trim() || Array.from(zone.name.trim()).length > 60,
    prefix: !/^[A-Z]{1,8}$/.test(prefix) || zones.some(other =>
      other !== zone && other.prefix.trim().toUpperCase() === prefix),
    capacity: !/^\d+$/.test(zone.capacity) || +zone.capacity < 1 || +zone.capacity > 2000,
  };
}

// Sample only the first labels and the last one, even for a full 2,000-place zone.
export function wardrobeLabelSample(zone: ZoneInput, zones: ZoneInput[]) {
  const issues = wardrobeZoneIssues(zone, zones);
  if (issues.prefix || issues.capacity) return [];
  const count = Number(zone.capacity);
  const numbers = count === 1 ? [1] : count === 2 ? [1, 2] : [1, 2, count];
  const prefix = zone.prefix.trim().toUpperCase();
  return numbers.map(number => prefix + String(number).padStart(3, "0"));
}

export function wardrobeMemberValid({ email }: StaffInput, index: number, staff: StaffInput[]) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && email.trim().length <= 254 &&
    staff.findIndex(member => member.email.trim().toLowerCase() === email.trim().toLowerCase()) === index;
}

export function wardrobeSetupCanContinue(draft: WardrobeSetupDraft): boolean {
  if (draft.step === 0) return draft.zones.length > 0 && draft.zones.every(zone =>
    !Object.values(wardrobeZoneIssues(zone, draft.zones)).some(Boolean));
  if (draft.step === 1) return draft.staff.every(wardrobeMemberValid);
  return wardrobeSetupCanContinue({ ...draft, step: 0 }) && wardrobeSetupCanContinue({ ...draft, step: 1 });
}

export function wardrobeInitialView(overview: Overview) {
  if (overview.eventEnded) return "archive";
  if (overview.zones.length || overview.deposits.length || overview.unclaimedCount > 0) return "operations";
  return overview.canManage ? "setup" : "not-ready";
}

type SetupResult = { kind: "saved" | "existing" | "incomplete" | "uncertain" | "blocked"; savedZones: number; savedStaff: number };

export async function saveWardrobeSetup(store: WardrobeStore, eventId: string, draft: WardrobeSetupDraft): Promise<SetupResult> {
  let savedZones = 0;
  let savedStaff = 0;
  const result = (kind: SetupResult["kind"]): SetupResult => ({ kind, savedZones, savedStaff });
  if (!wardrobeSetupCanContinue({ ...draft, step: 2 })) return result("blocked");

  await store.refresh(true);
  const read = () => {
    const { overview, eventId: selectedId, busy, error, syncError } = store.snapshot();
    return selectedId === eventId && !busy && !error && !syncError && overview?.eventId === eventId ? overview : undefined;
  };
  const initial = read();
  if (!initial) return result("uncertain");
  if (!initial.canManage || initial.eventEnded) return result("blocked");
  if (wardrobeInitialView(initial) === "operations") return result("existing");

  const confirmed = new Map<string, number>();
  const zonesChanged = (state: Overview) =>
    state.zones.length !== confirmed.size ||
    state.zones.some(actual => confirmed.get(actual.id) !== actual.revision);
  for (const zone of draft.zones) {
    const overview = read();
    if (!overview || !overview.canManage || overview.eventEnded) return result("uncertain");
    // Any new or edited zone outside this save's set indicates a concurrent
    // setup. Leave that configuration in place.
    if (zonesChanged(overview)) return result("incomplete");
    const prefix = zone.prefix.trim().toUpperCase();
    const command = await store.command({ ...zone, prefix, name: zone.name.trim(), action: "zone", capacity: +zone.capacity });
    const refreshed = store.snapshot().overview;
    const actual = refreshed?.eventId === eventId ? refreshed.zones.find(item =>
      item.prefix === prefix && item.name === zone.name.trim() && item.capacity === +zone.capacity &&
      item.kind === zone.kind && item.enabled === zone.enabled) : undefined;
    if (command || actual) savedZones++;
    if (!command || !actual || !read()) return result(command || actual ? "incomplete" : "uncertain");
    confirmed.set(actual.id, actual.revision);
    if (!refreshed || zonesChanged(refreshed)) return result("incomplete");
  }
  for (const member of draft.staff) {
    const overview = read();
    if (!overview?.canManage || overview.eventEnded || zonesChanged(overview)) return result("incomplete");
    const command = await store.command({ ...member, action: "staff", email: member.email.trim().toLowerCase() });
    if (!command) return result("incomplete");
    savedStaff++;
    const refreshed = read();
    if (!refreshed?.canManage || refreshed.eventEnded || zonesChanged(refreshed)) return result("incomplete");
  }
  return result("saved");
}
