import type { components } from "@packages/api-client/schema";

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
