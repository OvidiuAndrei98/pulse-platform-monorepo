import type { components } from "@packages/api-client/schema";
import type { StudioFilterGroup, StudioFilterValues } from "./filters";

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

export function registryGroups(types: RegistryType[], t: (key: string) => string, status: RegistryStatus) {
  const groups: StudioFilterGroup[] = [];
  if (types.length)
    groups.push({
      key: "ticketTypeId",
      label: t("regType"),
      options: types.map((item) => ({ value: item.id, label: item.name })),
    });
  groups.push({
    key: "kind",
    label: t("regKind"),
    options: [
      { value: "ticket", label: t("regPaid") },
      { value: "invitation", label: t("regInvite") },
    ],
  });
  if (status !== "unused")
    groups.push({
      key: "source",
      label: t("regMethod"),
      options: [
        { value: "online", label: "Online" },
        { value: "offline", label: "Offline" },
      ],
    });
  return groups;
}
export function registryFilters(values: StudioFilterValues, status: RegistryStatus) {
  const { kind, source, ticketTypeId } = values;
  return {
    ...(status !== "all" ? { status } : {}),
    ...(kind === "ticket" || kind === "invitation" ? { kind } : {}),
    ...((source === "online" || source === "offline") && status !== "unused" ? { source } : {}),
    ...(ticketTypeId ? { ticketTypeId } : {}),
  } satisfies Pick<Registry, "status" | "kind" | "source" | "ticketTypeId">;
}
