import assert from "node:assert/strict";
import test from "node:test";
import { WardrobeStore, type Command, type Overview, type Request, type Zone } from "@packages/app-core/wardrobe/model";
import { emptyWardrobeSetup, readWardrobeSetupDraft, saveWardrobeSetup, wardrobeInitialView, wardrobeLabelSample, wardrobeMemberValid, wardrobeSetupCanContinue } from "@packages/app-core/wardrobe/setup";

const eventId = "fixture-event";
const overview = (patch: Partial<Overview> = {}): Overview => ({
  eventId, title: "Test show", canManage: true, canRecover: true, accepting: false,
  eventEnded: false, unclaimedCount: 0, unclaimedItems: 0, zones: [], staff: [],
  deposits: [], nextCursor: "", audit: [], ...patch,
});
const firstZone: Zone = {
  id: "zone-1", prefix: "A", name: "Main desk", kind: "any", enabled: true,
  capacity: 120, occupied: 0, revision: 1,
};
const draft = () => ({
  ...emptyWardrobeSetup(),
  zones: [{ name: firstZone.name, prefix: firstZone.prefix, kind: firstZone.kind, enabled: true, capacity: "120" }],
});

test("label preview uses real place numbers only, without listing the entire zone", () => {
  const zone = draft().zones[0];
  const sample = (capacity: string) => wardrobeLabelSample({ ...zone, prefix: " ab ", capacity }, []);
  assert.deepEqual(sample("1"), ["AB001"]);
  assert.deepEqual(sample("2"), ["AB001", "AB002"]);
  assert.deepEqual(sample("0120"), ["AB001", "AB002", "AB120"]);
  assert.deepEqual(sample("2000"), ["AB001", "AB002", "AB2000"]);
  for (const invalid of ["", "0", "-5", "1.5", "2001", "10000"]) assert.deepEqual(sample(invalid), []);
  assert.deepEqual(wardrobeLabelSample(zone, [zone, { ...zone, prefix: "a" }]), []);
});

test("the team step highlights the repeated email and blocks review until corrected", () => {
  const staff = [" team@example.test ", "TEAM@example.test"].map(email => ({ email, role: "operator" as const }));
  assert.deepEqual(staff.map(wardrobeMemberValid), [true, false]);
  assert.equal(wardrobeSetupCanContinue({ ...draft(), staff, step: 1 }), false);
  staff[1].email = "second@example.test";
  assert.equal(wardrobeSetupCanContinue({ ...draft(), staff, step: 2 }), true);
});

async function fixture(initial: Overview, loseStaffResponse = false) {
  const state = { ...initial };
  const commands: Command[] = [];
  const request: Request = async <T>(path: string, options?: { method?: string; body?: unknown }) => {
    if (options?.method === "POST") {
      const command = options.body as Command;
      commands.push(command);
      if (command.action === "zone") state.zones = [...state.zones, firstZone];
      if (command.action === "staff" && loseStaffResponse) throw new Error("transport timeout");
      return { ok: true } as T;
    }
    if (path === "/wardrobe/events") return [{ id: eventId, title: state.title, canManage: true }] as T;
    return state as T;
  };
  const store = new WardrobeStore(request, { personal: false, autoSelectFirst: false });
  await store.change({ eventId });
  return { store, commands, state };
}

test("future, archived, configured and unauthorized cloakrooms have separate entry states", () => {
  assert.equal(wardrobeInitialView(overview()), "setup");
  assert.equal(wardrobeInitialView(overview({ canManage: false })), "not-ready");
  assert.equal(wardrobeInitialView(overview({ eventEnded: true, unclaimedCount: 1 })), "archive");
  assert.equal(wardrobeInitialView(overview({ zones: [{ ...firstZone, enabled: false }] })), "operations");
});

test("setup saves a zone once and a second client sees existing configuration", async () => {
  const first = await fixture(overview());
  assert.equal((await saveWardrobeSetup(first.store, eventId, draft())).kind, "saved");
  assert.deepEqual(first.commands.map(command => command.action), ["zone"]);
  const next = await fixture(first.state);
  assert.equal((await saveWardrobeSetup(next.store, eventId, draft())).kind, "existing");
  assert.equal(next.commands.length, 0);
});

test("setup preserves a successful zone on an uncertain staff response and does not repeat either write", async () => {
  const { store, commands } = await fixture(overview(), true);
  const form = { ...draft(), staff: [{ email: "crew@example.test", role: "operator" as const }] };
  assert.deepEqual(await saveWardrobeSetup(store, eventId, form), { kind: "incomplete", savedZones: 1, savedStaff: 0 });
  assert.equal((await saveWardrobeSetup(store, eventId, form)).kind, "existing");
  assert.deepEqual(commands.map(command => command.action), ["zone", "staff"]);
});

test("a conflicting or invalid local draft never writes configuration", async () => {
  const { store, commands } = await fixture(overview({ zones: [firstZone] }));
  const invalid = { ...draft(), zones: [{ ...draft().zones[0]!, capacity: "0" }] };
  assert.equal((await saveWardrobeSetup(store, eventId, invalid)).kind, "blocked");
  const restored = readWardrobeSetupDraft(JSON.stringify({ ...draft(), step: 2 }));
  assert.equal(restored.step, 2);
  assert.equal((await saveWardrobeSetup(store, eventId, restored)).kind, "existing");
  assert.equal(commands.length, 0);
});

test("a second station changing an already saved zone interrupts the remaining staff writes", async () => {
  const { store, commands, state } = await fixture(overview());
  store.subscribe(() => {
    if (commands.some(command => command.action === "staff")) {
      state.zones = [{ ...firstZone, name: "Changed at another desk", revision: 2 }];
    }
  });
  const form = { ...draft(), staff: [
    { email: "crew1@example.test", role: "operator" as const },
    { email: "crew2@example.test", role: "supervisor" as const },
  ] };
  assert.deepEqual(await saveWardrobeSetup(store, eventId, form), { kind: "incomplete", savedZones: 1, savedStaff: 1 });
  assert.deepEqual(commands.map(command => command.action), ["zone", "staff"]);
  store.dispose();
});
