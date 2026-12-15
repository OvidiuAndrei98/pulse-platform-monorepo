import type { components } from "@packages/api-client/schema";
import type { Mine } from "../wardrobe/model";

// These are navigation hints only. Studio reloads the authorized stations for each event.
export function profileShiftLinks(scan: boolean, mine?: Mine) {
  const deposit = mine?.deposits[0];
  const desk = !!mine?.staffAccess;
  return {
    shiftHint: scan ? desk ? "studioFlow.stationOptions" : "studioFlow.scan" : desk ? "studioFlow.wardrobe" : undefined,
    showBelongings: !!deposit || desk,
    depositHint: deposit && mine
      ? `${deposit.eventTitle} · ${deposit.number}${mine.deposits.length > 1 ? ` +${mine.deposits.length - 1}` : ""}`
      : undefined,
  } as const;
}

type ScannerEvent = components["schemas"]["ValidationEventResponse"];
type WardrobeEvent = components["schemas"]["WardrobeEvent"];

export type StudioOperatorStation = {
  id: string;
  title: string;
  startTime?: string;
  endTime?: string;
  locationName?: string;
  bannerUrl?: string;
  scan: boolean;
  desk: boolean;
};

export function stationSchedule(event: StudioOperatorStation, language: string, now: number) {
  const start = Date.parse(event.startTime ?? "");
  const end = Date.parse(event.endTime ?? "");
  return {
    live: start <= now && now < end,
    date: Number.isFinite(start) ? new Date(start).toLocaleString(language.startsWith("ro") ? "ro-RO" : "en-GB", {
      timeZone: "Europe/Bucharest", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    }) : "",
  };
}

function open(event: ScannerEvent | WardrobeEvent, now: number) {
  // Named staff can admit early. The API does not impose a start-time gate.
  return event.status === "published" && Date.parse(event.endTime ?? "") > now;
}

/**
 * Use only assignments returned for the signed-in account. Each refresh
 * replaces the previous set. Detail and mutation endpoints recheck access.
 */
export function studioOperatorStations(
  scannerEvents: readonly ScannerEvent[],
  wardrobeEvents: readonly WardrobeEvent[],
  now: number,
): StudioOperatorStation[] {
  const stations = new Map<string, StudioOperatorStation>();
  for (const event of scannerEvents) {
    if (!event.id || !open(event, now)) continue;
    const { id, title, startTime, endTime, locationName, bannerUrl } = event;
    stations.set(id, { id, title, startTime, endTime, locationName, bannerUrl, scan: true, desk: false });
  }
  for (const event of wardrobeEvents) {
    // Staff may still have property to return after admissions close.
    if (!event.id || (!open(event, now) && !((event.storedItems ?? 0) > 0))) continue;
    const { id, title, startTime, endTime, location, bannerUrl } = event;
    const current = stations.get(id);
    if (current) {
      current.desk = true;
      current.locationName ||= location;
      current.bannerUrl ||= bannerUrl;
    } else {
      stations.set(id, { id, title, startTime, endTime, locationName: location, bannerUrl, scan: false, desk: true });
    }
  }
  return [...stations.values()];
}
