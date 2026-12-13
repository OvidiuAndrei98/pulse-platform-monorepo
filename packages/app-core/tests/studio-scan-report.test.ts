import assert from "node:assert/strict";
import test from "node:test";
import { translate, type Copy } from "../src/i18n/translate";
import type { StudioOperations } from "../src/studio/operations";
import {
  matchesTeamMember, scanReportChart, scanReportGroups, scanReportPeriod, scanReportQuery, scanReportScope, scanReportTicks,
  teamFilterGroups, teamStatus,
} from "../src/studio/scanReport";

const en: Copy = (key, values) => translate("en", "studioFlow." + key, values);
const ro: Copy = (key, values) => translate("ro", "studioFlow." + key, values);
const scans: StudioOperations["scans"] = {
  totalTickets: 30, totalScanned: 17, minutes: Array(15).fill(1), staff: 3, duplicates: 2, refusals: 1,
};
const report = {
  gates: [
    { id: "uuid", name: "Main", recent: 3, total: 14 },
    { id: "unassigned", name: "", recent: 0, total: 3 },
  ],
  total: 14, minutes: [2, ...Array(14).fill(0)], duplicates: 2, refusals: 0,
};
const asOf = "2026-03-29T01:10:00.000Z";

test("the selected gate and result use independent windows without changing all-event minutes", () => {
  const query = scanReportQuery({ gateId: "uuid", result: "duplicates", entryMinutes: "30" });
  assert.deepEqual(query, { gateId: "uuid", result: "duplicates", entryMinutes: 30 });
  const data = { asOf, scans: { ...scans, report } };
  const chart = scanReportChart(data, query);
  assert.equal(chart.total, 2);
  assert.equal(chart.bars.length, 15);
  assert.equal(chart.bars[0]!.at, Date.parse(asOf) - 30 * 60_000);
  assert.equal(chart.bars[14]!.at, Date.parse(asOf) - 2 * 60_000);
  assert.equal(scanReportChart(data).total, 15);
  assert.deepEqual(scanReportTicks(chart.peak), [0, 1, 2]);
  assert.deepEqual(scanReportTicks(0), [0]);
  assert.deepEqual(scanReportTicks(6), [0, 3, 6]);
  assert.equal(scanReportPeriod(en, query, chart.total), "duplicate scans in 30 min");
  const hour = scanReportQuery({ gateId: "unassigned", result: "refusals", entryMinutes: "60" });
  assert.equal(scanReportChart(data, hour).bars[0]!.at, Date.parse(asOf) - 60 * 60_000);
  assert.equal(scanReportPeriod(ro, hour, 1), "alt refuz în 60 min");
  assert.deepEqual(scanReportQuery({ entryMinutes: "20", result: "unknown", gateId: "" }), { entryMinutes: 15 });
});

test("an older API can only supply the default report and malformed buckets fail validation", () => {
  const data = { scans, asOf };
  assert.equal(scanReportChart(data, scanReportQuery({})).total, 15);
  for (const values of [{ gateId: "uuid" }, { result: "duplicates" }, { entryMinutes: "60" }]) {
    assert.throws(() => scanReportChart(data, scanReportQuery(values)), /STUDIO_REPORT_UNAVAILABLE/);
  }
  const malformed = { ...report, minutes: [1, 2] };
  assert.throws(() => scanReportChart({ asOf, scans: { ...scans, report: malformed } }, { entryMinutes: 30 }),
    /INVALID_STUDIO_SCAN_WINDOW/);
});

test("gate selection is meaningful only across multiple gates and coverage determines available results", () => {
  const groups = scanReportGroups(report, en);
  assert.deepEqual(groups.map(g => g.key), ["gateId", "entryMinutes", "result"]);
  assert.deepEqual(groups[0]!.options.map(o => o.label), ["All gates", "Main", "No gate assigned"]);
  assert.deepEqual(groups[1]!.options.map(o => o.label), ["15 min", "30 min", "1 hour"]);
  assert.deepEqual(groups[2]!.options.map(o => o.label), ["All", "Duplicates", "Refused"]);
  const single = { ...report, gates: report.gates.slice(0, 1), duplicates: null, refusals: null };
  assert.deepEqual(scanReportGroups(single, ro).map(g => g.label), ["Interval"]);
});

test("event-wide rejection history survives the introduction of gate breakdowns", () => {
  const data = { ...scans, report: { ...report, gates: [...report.gates].reverse() } };
  const all = scanReportScope(data);
  assert.equal(all.rejections.refusals, 1);
  assert.deepEqual(all.gates?.map(gate => gate.id), ["uuid", "unassigned"]);
  const gate = scanReportScope(data, "uuid");
  assert.equal(gate.rejections.refusals, 0);
  assert.deepEqual(gate.gates?.map(gate => gate.name), ["Main"]);
  assert.equal(data.report.gates[0]!.id, "unassigned");
});

test("a teammate can be online for one assignment only and unknown presence matches neither status", () => {
  const members = [
    { role: "entry", online: true }, { role: "desk", online: false }, { role: "entry" },
  ];
  assert.deepEqual(members.filter(m => matchesTeamMember(m, {})), members);
  assert.deepEqual(members.filter(m => matchesTeamMember(m, { availability: "offline" })), [members[1]]);
  assert.deepEqual(members.filter(m => matchesTeamMember(m, { role: "entry", availability: "online" })), [members[0]]);
  assert.deepEqual(members.filter(m => matchesTeamMember(m, { role: "desk", availability: "online" })), []);
  assert.equal(teamStatus(undefined), "teamUnknown");
  assert.deepEqual(teamFilterGroups(false, true, ro).map(g => g.key), ["role", "availability"]);
  assert.deepEqual(teamFilterGroups(true, true, ro).map(g => g.key), ["availability"]);
  assert.deepEqual(teamFilterGroups(false, false, en).map(g => g.key), ["role"]);
});
