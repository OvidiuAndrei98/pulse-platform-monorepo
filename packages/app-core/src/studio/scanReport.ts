import type { operations } from "@packages/api-client/schema";
import type { Copy } from "../i18n/translate";
import type { StudioFilterGroup, StudioFilterValues } from "./filters";
import { studioScanChart, type StudioOperations } from "./operations";

type Report = NonNullable<StudioOperations["scans"]["report"]>;

type OperationsQuery = NonNullable<operations["DashboardOperations_getStudioOperations"]["parameters"]["query"]>;
export type ScanReportQuery = OperationsQuery & Required<Pick<OperationsQuery, "entryMinutes">>;
export type OperationsView = ScanReportQuery | "summary";

export function operationsQuery(view?: OperationsView): ScanReportQuery | undefined {
  return view === "summary" ? { entryMinutes: 60 } : view;
}

// The summary needs both periods in one snapshot. Keep the 15-minute chart
// for its KPI and accept the optional hourly report only for this request.
export function operationsSnapshot(data: StudioOperations, view?: OperationsView) {
  return {
    ...data,
    chart: scanReportChart(data, view === "summary" ? undefined : view),
    summaryHour: view === "summary" ? data.scans.report?.minutes : undefined,
  };
}

/** Unset options select the default 15-minute admissions graph. */
export function scanReportQuery({ entryMinutes, gateId, result }: StudioFilterValues): ScanReportQuery {
  return {
    entryMinutes: entryMinutes === "60" ? 60 : entryMinutes === "30" ? 30 : 15,
    ...(gateId ? { gateId } : {}),
    ...(result === "duplicates" || result === "refusals" ? { result } : {}),
  };
}

export function scanReportChart(data: Pick<StudioOperations, "asOf" | "scans">, query?: ScanReportQuery) {
  const { report } = data.scans;
  if (!query || !report) {
    // Older servers only have an unfiltered 15-minute series.
    if (query && (query.entryMinutes !== 15 || query.gateId || query.result))
      throw new Error("STUDIO_REPORT_UNAVAILABLE");
    return studioScanChart(data);
  }
  const chart = studioScanChart({ ...data, scans: { ...data.scans, minutes: report.minutes } });
  const end = Date.parse(data.asOf);
  const step = query.entryMinutes * 60_000 / chart.bars.length;
  return {
    ...chart,
    bars: chart.bars.map(({ count }, i) => ({ count, at: end - (chart.bars.length - i) * step })),
  };
}

export function scanReportPeriod(t: Copy, query: ScanReportQuery, count: number) {
  const key = query.result === "duplicates" ? "reportDuplicates" :
    query.result === "refusals" ? "reportRefusals" : "reportAdmissions";
  return t(key, { minutes: query.entryMinutes, count });
}

/** Label only integer counts, including for quiet gates with one or two arrivals. */
export function scanReportTicks(peak: number) {
  if (peak < 4) return Array.from({ length: peak + 1 }, (_, index) => index);
  return [0, Math.round(peak / 2), peak];
}

export function scanGateName(gate: Report["gates"][number], t: Copy) {
  return gate.id === "unassigned" ? t("reportNoGate") : gate.name;
}

function orderedGates(report: Report) {
  return [...report.gates].sort((a, b) => Number(a.id === "unassigned") - Number(b.id === "unassigned"));
}

export function scanReportScope(scans: StudioOperations["scans"], gateId?: string) {
  const { report } = scans;
  return {
    gates: report && orderedGates(report).filter(gate => !gateId || gate.id === gateId),
    // The event may have recorded rejections before individual gates were tracked.
    rejections: gateId && report ? report : scans,
  };
}

export function scanReportGroups(report: Report, t: Copy): StudioFilterGroup[] {
  const groups: StudioFilterGroup[] = [];
  if (report.gates.length > 1) groups.push({
    key: "gateId",
    label: t("reportGate"),
    options: [
      { value: "", label: t("reportAllGates") },
      ...orderedGates(report).map(gate => ({ value: gate.id, label: scanGateName(gate, t) })),
    ],
  });
  groups.push({
    key: "entryMinutes",
    label: t("reportRange"),
    options: [
      { value: "", label: "15 min" },
      { value: "30", label: "30 min" },
      { value: "60", label: t("reportHour") },
    ],
  });
  if (report.duplicates != null || report.refusals != null) groups.push({
    key: "result",
    label: t("reportResult"),
    options: [
      { value: "", label: t("teamEveryone") },
      ...(report.duplicates == null ? [] : [{ value: "duplicates", label: t("duplicates") }]),
      ...(report.refusals == null ? [] : [{ value: "refusals", label: t("reportRefused") }]),
    ],
  });
  return groups;
}

export function teamFilterGroups(external: boolean, presence: boolean, t: Copy): StudioFilterGroup[] {
  const groups: StudioFilterGroup[] = [];
  const all = { value: "", label: t("teamEveryone") };
  if (!external) groups.push({
    key: "role",
    label: t("teamAssignment"),
    options: [all, { value: "entry", label: t("entryRole") }, { value: "desk", label: t("wardrobe") }],
  });
  if (presence) groups.push({
    key: "availability",
    label: t("teamAvailability"),
    options: [all, { value: "online", label: t("teamOnline") }, { value: "offline", label: t("teamOffline") }],
  });
  return groups;
}

export function teamStatus(online?: boolean) {
  return online === true ? "teamOnline" : online === false ? "teamOffline" : "teamUnknown";
}

/** Presence belongs to a station assignment. Missing data must never imply offline. */
export function matchesTeamMember(member: { role: string; online?: boolean }, filters: StudioFilterValues) {
  return (!filters.role || member.role === filters.role) &&
    (!filters.availability || (filters.availability === "online" && member.online === true) ||
      (filters.availability === "offline" && member.online === false));
}
