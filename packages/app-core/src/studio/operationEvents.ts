import { wardrobeEventPhase } from "../wardrobe/flow";
import type { WardrobeEvent } from "../wardrobe/model";

type OrganizerEvent = {
  id: string;
  title: string;
  organizerId: string;
  status: string;
  startTime: string;
  endTime: string;
  locationName?: string | null;
  bannerUrl?: string | null;
  externalTicketUrl?: string | null;
};

export type OperationCatalog =
  | { area: "team" | "scans"; events: readonly OrganizerEvent[]; ownerId: string }
  | { area: "wardrobe"; events: readonly WardrobeEvent[] };

// On the scans report the picker also confirms the venue and date of a single event.
export function showOperationEventPicker(area: OperationCatalog["area"], optionCount: number) {
  return optionCount >= (area === "scans" ? 1 : 2);
}

export function operationEventOptions(catalog: OperationCatalog, current: string, ro: boolean, now = Date.now()) {
  // The cloakroom catalog can also contain staff assignments at other organizers' events.
  const allowed = catalog.area === "wardrobe"
    ? catalog.events.filter(event =>
        event.canManage && (event.id === current || wardrobeEventPhase(event, now) !== "other"))
      .map(event => ({ ...event, locationName: event.location }))
    : catalog.events.filter(event =>
        event.organizerId === catalog.ownerId &&
        (catalog.area !== "scans" || !event.externalTicketUrl) &&
        (event.id === current || (["published", "scheduled"].includes(event.status) && Date.parse(event.endTime) > now)));
  if (!allowed.some(event => event.id === current)) return [];
  const format = new Intl.DateTimeFormat(ro ? "ro-RO" : "en-GB", {
    day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Bucharest",
  });
  return allowed.map(event => {
    const time = Date.parse(event.startTime ?? "");
    return {
      value: event.id,
      label: event.title,
      image: event.bannerUrl || undefined,
      subtitle: [event.locationName, Number.isFinite(time) ? format.format(time) : ""].filter(Boolean).join(" · "),
    };
  });
}
