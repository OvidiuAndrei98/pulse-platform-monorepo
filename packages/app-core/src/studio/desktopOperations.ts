import type { components } from "@packages/api-client/schema";
import type { Deposit, Overview, Zone } from "../wardrobe/model";
import { normalizeStudioSearch } from "./filters";

export type EntryRow = components["schemas"]["ValidationScanHistoryItem"];

// The history response identifies the scanner, not the guest or a named gate.
export function matchEntries(rows: readonly EntryRow[], search: string) {
  const term = normalizeStudioSearch(search);
  return term ? rows.filter(row => normalizeStudioSearch(
    [row.scannedBy?.name, row.ticketType, row.ticketId].join(" "),
  ).includes(term)) : rows;
}

export function scanTime(at: string) {
  return new Date(at).toLocaleTimeString("en-GB", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" });
}

export function matchStored(overview: Overview, zone: Zone, search: string) {
  const term = normalizeStudioSearch(search);
  return overview.deposits.filter(item => item.eventId === overview.eventId &&
    item.zoneId === zone.id && item.status === "stored" &&
    (!term || normalizeStudioSearch(item.number + " " + item.customerName).includes(term)));
}

// Filtering/pagination must never make an unknown place look available.
// Keep authoritative capacity and occupancy when the full map cannot be resolved.
export function cloakroomMap(overview: Overview, zone: Zone) {
  if (zone.capacity > 100 || zone.capacity <= 0) return;
  const occupied = new Map<string, Deposit>();
  for (const row of overview.deposits) {
    if (row.eventId !== overview.eventId || row.zoneId !== zone.id ||
      (row.status !== "stored" && row.status !== "reserved")) continue;
    if (occupied.has(row.number)) return;
    occupied.set(row.number, row);
  }
  if (occupied.size !== zone.occupied) return;
  const places = Array.from({ length: zone.capacity }, (_, i) => {
    const number = zone.prefix + String(i + 1).padStart(3, "0");
    const deposit = occupied.get(number);
    occupied.delete(number);
    return { number, deposit };
  });
  return occupied.size === 0 ? places : undefined;
}
