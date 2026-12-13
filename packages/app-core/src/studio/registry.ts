import type { components } from "@packages/api-client/schema";
import { studioHistoryCriteria, studioHistoryGroups, type StudioFilterGroup, type StudioFilterValues } from "./filters";

type Registry = components["schemas"]["TicketRegistryRequest"];
type RegistryResult = components["schemas"]["TicketRegistryResponse"];
export type RegistryStatus = NonNullable<Registry["status"]>;
export type RegistryType = { id: string; name: string };
export const registryStatuses = [
  ["all", "regAll"],
  ["checked_in", "regIn"],
  ["unused", "regOut"],
] as const;

export function registryOptions(page: RegistryResult) {
  const options = new Map<string, string>();
  if ("ticketTypes" in page && Array.isArray(page.ticketTypes)) {
    for (const entry of page.ticketTypes) if (entry?.id && entry?.name) options.set(entry.id, entry.name);
  }
  for (const item of page.tickets) if (item.ticketTypeId) options.set(item.ticketTypeId, item.ticketType);
  return [...options].map(([id, name]) => ({ id, name }));
}

export function registryGroups(
  types: RegistryType[],
  t: (key: string) => string,
  status: RegistryStatus,
  language = "en",
  gates?: readonly RegistryType[],
) {
  const groups: StudioFilterGroup[] = [];
  // An empty list still advertises team/time support. Old servers omit gates.
  if (status === "checked_in" && gates) {
    const [scope, minutes, gate] = studioHistoryGroups(language, gates);
    if (gate) groups.push(gate);
    groups.push(scope, minutes);
  }
  const all = { value: "", label: t("advHistory") };
  if (types.length)
    groups.push({
      key: "ticketTypeId",
      label: t("regType"),
      options: [all, ...types.map((item) => ({ value: item.id, label: item.name }))],
    });
  groups.push({
    key: "kind",
    label: t("regKind"),
    options: [
      all,
      { value: "ticket", label: t("regPaid") },
      { value: "invitation", label: t("regInvite") },
    ],
  });
  if (status !== "unused")
    groups.push({
      key: "source",
      label: t("regMethod"),
      options: [
        all,
        { value: "online", label: "Online" },
        { value: "offline", label: "Offline" },
      ],
    });
  return groups;
}
export function registryFilters(
  values: StudioFilterValues,
  status: RegistryStatus,
  gates?: readonly RegistryType[],
  now = Date.now(),
) {
  const { kind, source, ticketTypeId, gateId = "", scope = "", minutes = "" } = values;
  const knownGate = gates?.length && (gateId === "unassigned" || gates.some(gate => gate.id === gateId));
  const entry = status === "checked_in" && gates
    ? studioHistoryCriteria({ scope, minutes, gateId: knownGate ? gateId : "" }, now)
    : undefined;
  return {
    ...(status !== "all" ? { status } : {}),
    ...(kind === "ticket" || kind === "invitation" ? { kind } : {}),
    ...((source === "online" || source === "offline") && status !== "unused" ? { source } : {}),
    ...(ticketTypeId ? { ticketTypeId } : {}),
    ...(entry?.scope === "mine" ? { scope: entry.scope } : {}),
    ...(entry?.range.gateId ? { gateId: entry.range.gateId } : {}),
    ...(entry?.range.from && entry.range.until ? { from: entry.range.from, until: entry.range.until } : {}),
  } satisfies Omit<Registry, "query" | "limit" | "cursor">;
}

type RegistrySelections = Record<RegistryStatus, { values: StudioFilterValues; filters: ReturnType<typeof registryFilters> }>;
export const initialRegistrySelections: RegistrySelections = {
  all: { values: {}, filters: {} },
  checked_in: { values: {}, filters: {status: "checked_in"} },
  unused: { values: {}, filters: {status: "unused"} },
};

// Keep the exact UTC range across page loads, retries and tab changes.
// Reapplying unchanged filters must not append the same cursor twice.
export function applyRegistryFilters(
  current: RegistrySelections,
  status: RegistryStatus,
  values: StudioFilterValues,
  gates?: readonly RegistryType[],
  now = Date.now(),
): RegistrySelections {
  const filters = registryFilters(values, status, gates, now);
  if (JSON.stringify(current[status].filters) === JSON.stringify(filters)) return current;
  return { ...current, [status]: { values, filters } };
}
