import assert from "node:assert/strict";
import test from "node:test";
import { changeHistoryScope, studioHistoryCriteria, studioHistoryGroups, studioFilterSelection } from "../src/studio/filters";

test("the history defaults use the complete edition and disclose only supported controls", () => {
  assert.deepEqual(studioHistoryCriteria({}), { scope: "all", values: {}, range: {} });
  assert.deepEqual(studioHistoryCriteria({ minutes: "30", scope: "all", gate: "unknown" }), studioHistoryCriteria({}));
  for (const language of ["en", "ro-RO"]) {
    const groups = studioHistoryGroups(language);
    assert.deepEqual(groups.map(group => group.key), ["scope", "minutes"]);
    assert.deepEqual(groups.map(group => group.options.map(option => option.value)), [["", "mine"], ["", "60", "15"]]);
    assert.equal(studioFilterSelection(groups, {}).length, 0);
    assert.equal(studioFilterSelection(groups, { scope: "mine", minutes: "60" }).length, 2);
  }
});

test("archive filters use event-local midnight and scope changes retain a real gate", () => {
  const gateId = "babf85af-64f5-4e8e-bbfa-7ccf0ddd79aa";
  const groups = studioHistoryGroups("ro", [{ id: gateId, name: "Nord" }], true);
  assert.deepEqual(groups.map(group => group.key), ["scope", "midnight", "gateId"]);
  const criteria = studioHistoryCriteria({ gateId, midnight: "after", minutes: "15" });
  assert.deepEqual(criteria.range, { gateId, midnight: "after" });
  assert.deepEqual(changeHistoryScope(criteria, "mine").range, criteria.range);
  assert.equal(studioFilterSelection(groups, criteria.values).length, 2);
  assert.deepEqual(studioHistoryCriteria({ gateId: "unassigned" }).range, { gateId: "unassigned" });
  assert.deepEqual(studioHistoryCriteria({ gateId: "unknown", midnight: "unknown" }), studioHistoryCriteria({}));
});

test("bounded check-ins anchor once, including at a change of clocks, until refresh", () => {
  const end = Date.parse("2026-10-25T01:03:00.015Z");
  const criteria = studioHistoryCriteria({ scope: "mine", minutes: "15" }, end);
  assert.deepEqual(criteria.range, { from: "2026-10-25T00:48:00.015Z", until: "2026-10-25T01:03:00.015Z" });
  const team = changeHistoryScope(criteria, "all");
  assert.equal(team.scope, "all");
  assert.equal(team.range, criteria.range);
  assert.deepEqual(team.values, { minutes: "15" });
  assert.deepEqual(changeHistoryScope(team, "mine"), criteria);
  assert.deepEqual(studioHistoryCriteria(team.values, end + 60_000).range,
    { from: "2026-10-25T00:49:00.015Z", until: "2026-10-25T01:04:00.015Z" });
  assert.deepEqual(studioHistoryCriteria({ minutes: "60" }, end).range,
    { from: "2026-10-25T00:03:00.015Z", until: "2026-10-25T01:03:00.015Z" });
});
