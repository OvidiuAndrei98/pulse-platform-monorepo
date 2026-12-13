import assert from "node:assert/strict";
import test from "node:test";
import { registryFilters, registryGroups, applyRegistryFilters, initialRegistrySelections } from "../src/studio/registry";

const gate = { id: "00000000-0000-4000-8000-000000000001", name: "Main" };
const ticketType = { id: "00000000-0000-4000-8000-000000000002", name: "VIP" };
const t = (key: string) => key;
const now = Date.parse("2035-02-01T22:00:00Z");
const entry = { gateId: gate.id, scope: "mine", minutes: "15" };

test("the checked-in registry distinguishes older servers, unnamed stations and named gates", () => {
  const groups = (gates?: typeof gate[]) => registryGroups([ticketType], t, "checked_in", "en", gates);
  const keys = (gates?: typeof gate[]) => groups(gates).map(group => group.key);
  const basic = ["ticketTypeId", "kind", "source"];
  assert.deepEqual(keys(), basic);
  assert.deepEqual(keys([]), ["scope", "minutes", ...basic]);
  assert.deepEqual(keys([gate]), ["gateId", "scope", "minutes", ...basic]);
  assert.deepEqual(groups([gate])[0]?.options.map(option => option.value), ["", gate.id, "unassigned"]);
  for (const group of groups([gate])) assert.equal(group.options.filter(option => !option.value).length, 1);
  assert.equal(registryGroups([], t, "checked_in", "ro", [gate])[0]?.label, "Poartă");
  assert.deepEqual(registryGroups([ticketType], t, "all", "en", [gate]).map(group => group.key), basic);
  assert.deepEqual(registryGroups([ticketType], t, "unused", "en", [gate]).map(group => group.key), basic.slice(0, 2));
});

test("checked-in criteria combine gate, team, fixed UTC interval, type and entry method", () => {
  const filters = registryFilters({ ...entry, kind:"ticket", source:"offline", ticketTypeId:ticketType.id, midnight:"after" },
    "checked_in", [gate], now);
  assert.deepEqual(filters, {
    status:"checked_in", kind:"ticket", source:"offline", ticketTypeId:ticketType.id, gateId:gate.id,
    scope:"mine", from:"2035-02-01T21:45:00.000Z", until:"2035-02-01T22:00:00.000Z",
  });
  const checked = applyRegistryFilters(initialRegistrySelections,"checked_in",
    { ...entry, minutes: "60", gateId: "unassigned" }, [gate], now);
  const { filters: applied } = checked.checked_in;
  assert.equal(applied.gateId, "unassigned");
  assert.equal(Date.parse(applied.until!) - Date.parse(applied.from!), 3600000);
  const next = applyRegistryFilters(checked, "all", {kind:"ticket"}, [gate], now + 30000);
  assert.equal(next.checked_in.filters, applied);
  assert.equal(applyRegistryFilters(next, "all", {kind:"ticket"}, [gate], now + 60000), next);
  const refresh = applyRegistryFilters(next, "checked_in", checked.checked_in.values, [gate], now + 60000);
  assert.equal(refresh.checked_in.filters.until, "2035-02-01T22:01:00.000Z");
});

test("unsupported, unknown and inactive check-in filters cannot constrain other tabs", () => {
  assert.deepEqual(registryFilters(entry, "all", [gate]), {});
  assert.deepEqual(registryFilters(entry, "unused", [gate]), {status:"unused"});
  assert.deepEqual(registryFilters(entry, "checked_in"), {status:"checked_in"});
  assert.deepEqual(registryFilters({ ...entry, minutes:"45" }, "checked_in", []), {status:"checked_in",scope:"mine"});
  assert.deepEqual(registryFilters({gateId:ticketType.id, scope:"all", midnight:"before"}, "checked_in", [gate]),
    {status:"checked_in"});
});
