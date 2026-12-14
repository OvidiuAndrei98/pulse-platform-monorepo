import test from "node:test";
import assert from "node:assert/strict";
import { WardrobeStore, type Overview, type Request, type Zone } from "@packages/app-core/wardrobe/model";
import { placeRange, saveSettingsEdit, settingsCommand, startSettingsEdit, type SettingsEdit } from "@packages/app-core/wardrobe/settings";

const zone: Zone = {
  id: "zone", name: "Main", prefix: "A", capacity: 22, occupied: 14, enabled: true, revision: 3, kind: "any",
};
const member = { id: "member", name: "Fixture", role: "operator" } as const;
const data: Overview = {
  eventId: "show", title: "Test", canManage: true, canRecover: true, accepting: true, eventEnded: false,
  unclaimedCount: 0, unclaimedItems: 0, zones: [zone], staff: [member], deposits: [], nextCursor: "", audit: [],
};
const rename = { mode: "rename", zone, name: "  Front  " } as const;
const invite = { mode: "invite", role: "operator", email: "  staff@example.invalid " } as const;
const remove = { mode: "remove", member } as const;

test("zone settings suggest unused letters and validate capacity, prefix and zone count", () => {
  const draft = startSettingsEdit(data, false);
  assert.ok(draft.mode === "add");
  assert.equal(draft.zone.prefix, "B");
  assert.equal(settingsCommand(data, draft, false).command, undefined);
  const added = { ...draft, zone: { ...draft.zone, name: " Back ", capacity: "2000" } };
  assert.deepEqual(settingsCommand(data, added, true).command,
    { action: "zone", name: "Back", kind: "any", capacity: 2000, prefix: "B", enabled: true });
  assert.equal(placeRange("B", 2000), "B001–B2000");
  for (const patch of [{ prefix: "a" }, { prefix: "A1" }, { capacity: "2001" }, { capacity: "0" }, { name: " " }]) {
    assert.ok(settingsCommand(data, { ...added, zone: { ...added.zone, ...patch } }, true).error);
  }
  assert.ok(settingsCommand({ ...data, zones: Array(20).fill(zone) }, added, false).error);
});

test("rename and pause only change the requested field and respect the zone revision", () => {
  const current = { action: "zone", zoneId: "zone", revision: 3, prefix: "A", capacity: 22, kind: "any" };
  assert.deepEqual(settingsCommand(data, rename, false).command, { ...current, name: "Front", enabled: true });
  assert.deepEqual(settingsCommand(data, { mode: "toggle", zone }, false).command, { ...current, name: "Main", enabled: false });
  const changed = { ...data, zones: [{ ...zone, revision: 4, enabled: false }] };
  assert.ok(settingsCommand(changed, rename, true).error);
  assert.ok(settingsCommand(changed, { mode: "toggle", zone }, false).error);
});

test("team edits require current access and the same membership", () => {
  assert.deepEqual(settingsCommand(data, invite, false).command,
    { action: "staff", role: "operator", email: "staff@example.invalid" });
  assert.ok(settingsCommand(data, { ...invite, email: "bad" }, false).error);
  assert.ok(settingsCommand({ ...data, staff: [{ ...member, role: "supervisor" }] }, remove, false).error);
  assert.deepEqual(settingsCommand(data, remove, false).command, { action: "remove-staff", userId: "member" });
  for (const edit of [invite, remove, rename]) {
    assert.ok(settingsCommand({ ...data, canManage: false }, edit, false).error);
    assert.ok(settingsCommand({ ...data, eventEnded: true }, edit, false).error);
  }
});

test("settings stay locked through a delayed reread and cannot target a different event", async () => {
  for (const edit of [rename, invite, remove] as SettingsEdit[]) {
    let release!: () => void, reading!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { reading = resolve; });
    let count = 0;
    const request: Request = async <T>(path: string, options?: {method?: string}) => {
      if (options?.method === "POST") { count++; return {} as T; }
      if (path === "/wardrobe/events") return [{ id: data.eventId, title: data.title, canManage: true }] as T;
      if (count) { reading(); await pending; }
      return data as T;
    };
    const store = new WardrobeStore(request, { personal: false, autoSelectFirst: false });
    await store.change({ eventId: data.eventId });
    assert.equal(await saveSettingsEdit(store, "another", edit, false), false);
    const save = saveSettingsEdit(store, data.eventId, edit, false);
    await started;
    assert.equal(store.snapshot().busy, true);
    assert.equal(await saveSettingsEdit(store, data.eventId, edit, false), false);
    await store.change({ eventId: "another" });
    assert.equal(store.snapshot().eventId, data.eventId);
    release();
    assert.equal(await save, true);
    assert.equal(store.snapshot().busy, false);
    assert.equal(count, 1);
    store.dispose();
  }
});
