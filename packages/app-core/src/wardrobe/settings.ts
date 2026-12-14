import { wardrobeDeskText } from "./flow";
import { wardrobeText, type Command, type Overview, type WardrobeStore, type Zone } from "./model";
import { newWardrobeZone, wardrobeZoneIssues } from "./setup";
import { resources } from "../i18n/resources";

export type ZoneSettingsProps = {
  data: Overview;
  store: WardrobeStore;
  ro: boolean;
  busy: boolean;
  loading: boolean;
  error?: unknown;
  syncError?: unknown;
  onBack: () => void;
};

type Member = Overview["staff"][number];
export type SettingsEdit =
  | { mode: "add"; zone: ReturnType<typeof newWardrobeZone> }
  | { mode: "rename"; zone: Zone; name: string }
  | { mode: "invite"; email: string; role: Member["role"] }
  | { mode: "remove"; member: Member };

export const maxZones = 20;
export function startSettingsEdit(data: Overview, team: boolean): SettingsEdit {
  if (team) return { mode: "invite", email: "", role: "operator" };
  const prefix = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").find(letter =>
    !data.zones.some(z => z.prefix === letter));
  return { mode: "add", zone: newWardrobeZone(prefix) };
}

export function placeRange(prefix: string, capacity: number) {
  return prefix + "001–" + prefix + String(capacity).padStart(3, "0");
}

export function settingsForm(edit: SettingsEdit, ro: boolean) {
  const c = wardrobeText(ro);
  const desk = wardrobeDeskText(ro);
  switch (edit.mode) {
    case "add": return { title: desk.addZone, submit: c.createZone, hint: c.zonesHint };
    case "rename": return { title: desk.rename, submit: desk.saveZone, hint: placeRange(edit.zone.prefix, edit.zone.capacity) };
    case "invite": return { title: c.addStaff, submit: c.addStaff, hint: desk[edit.role] };
    case "remove": return { title: c.removeConfirm, submit: c.remove, hint: edit.member.name + " · " + c[edit.member.role] };
  }
}

// Recheck the edit against live data. Never replay a stale name or a paused
// state from the form over a change made at a different station.
type SettingsAction = SettingsEdit | { mode: "toggle"; zone: Zone };
export function settingsCommand(data: Overview, edit: SettingsAction, ro: boolean): {
  command?: Command; error?: string;
} {
  const c = wardrobeText(ro);
  const messages = resources[ro ? "ro" : "en"].translation.wardrobeSetup;
  if (!data.canManage || data.eventEnded) return { error: c.changed };
  switch (edit.mode) {
    case "add": {
      if (data.zones.length >= maxZones) return { error: c.zoneLimit };
      const { name, kind, capacity, prefix } = edit.zone;
      const issues = wardrobeZoneIssues(edit.zone, data.zones.map(z => ({ ...z, capacity: String(z.capacity) })));
      if (issues.prefix && prefix) return { error: messages.prefixError };
      if (issues.capacity && capacity) return { error: messages.capacityError };
      if (issues.name && name) return { error: messages.nameError };
      if (Object.values(issues).some(Boolean)) return {};
      return { command: { action: "zone", name: name.trim(), prefix: prefix.trim().toUpperCase(), kind, capacity: Number(capacity), enabled: true } };
    }
    case "toggle":
    case "rename": {
      const current = data.zones.find(z => z.id === edit.zone.id);
      if (!current || current.revision !== edit.zone.revision) return { error: c.changed };
      const { id, revision, prefix, capacity, kind, enabled } = current;
      const name = edit.mode === "rename" ? edit.name.trim() : current.name;
      if (!name || Array.from(name).length > 60) return { error: messages.nameError };
      if (edit.mode === "rename" && name === current.name) return {};
      return { command: { action: "zone", zoneId: id, revision, prefix, capacity, kind, name,
        enabled: edit.mode === "toggle" ? !enabled : enabled } };
    }
    case "invite": {
      const email = edit.email.trim();
      if (!email) return {};
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: messages.emailError };
      return { command: { action: "staff", email, role: edit.role } };
    }
    case "remove": {
      if (!data.staff.some(m => m.id === edit.member.id && m.role === edit.member.role)) return { error: c.changed };
      return { command: { action: "remove-staff", userId: edit.member.id } };
    }
  }
}

export async function saveSettingsEdit(store: WardrobeStore, eventId: string, edit: SettingsAction, ro: boolean) {
  const state = store.snapshot();
  if (state.busy || state.syncError || state.eventId !== eventId || state.overview?.eventId !== eventId) return false;
  const { command } = settingsCommand(state.overview, edit, ro);
  return !!command && !!(await store.command(command));
}
