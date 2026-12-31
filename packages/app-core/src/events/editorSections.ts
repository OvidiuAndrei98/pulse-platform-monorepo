export const basicsFields: Array<'title' | 'bannerUrl' | 'description' | 'category' | 'vibe'> = [
  "title",
  "bannerUrl",
  "description",
  "category",
  "vibe",
];
export const scheduleFields: Array<'startTime' | 'endTime' | 'locationName' | 'city' | 'latitude' | 'longitude' | 'googlePlaceId'> = [
  "startTime",
  "endTime",
  "locationName",
  "city",
  "latitude",
  "longitude",
  "googlePlaceId",
];
export type EditorSection = "details" | "lineup" | "tickets" | "admin";

// Drafts contain plain form values. An omitted optional field survives a JSON
// round trip as undefined. Whitespace, array order, ids and types are significant.
export function sameEditorValues(initial: unknown, current: unknown): boolean {
  if (Object.is(initial, current)) return true;
  if (!initial || !current || typeof initial !== "object" || typeof current !== "object") return false;
  if (Array.isArray(initial) || Array.isArray(current)) {
    return Array.isArray(initial) && Array.isArray(current) && initial.length === current.length &&
      initial.every((item, index) => sameEditorValues(item, current[index]));
  }
  const before = initial as Record<string, unknown>;
  const after = current as Record<string, unknown>;
  return Object.keys(before).every(key => sameEditorValues(before[key], after[key])) &&
    Object.keys(after).every(key => Object.prototype.hasOwnProperty.call(before, key) || after[key] === undefined);
}

const locationKeys = ["locationSelection", "locationName", "city", "locationAddress", "latitude", "longitude", "googlePlaceId"] as const;
type EditionLocation = Partial<Record<(typeof locationKeys)[number], unknown>>;

// Two edits may keep the same provider ID but change the organizer's arrival instructions.
// The API accepts an omitted selection only when the original location is unchanged.
export function sameEditorLocation(initial: EditionLocation, current: EditionLocation) {
  return locationKeys.every(key => sameEditorValues(initial[key], current[key]));
}

// Route validation errors to visible controls, including errors in collapsed sections.
export function getErrorDestination(
  errors: Partial<Record<(typeof basicsFields)[number] | (typeof scheduleFields)[number] | 'lineup' | 'ticketingMode' | 'externalTicketUrl' | 'ticketTypes' | 'organizerAbsorbsServiceFee' | 'vatPercentage' | 'status' | 'publishAt', unknown>>,
  mode: "create" | "edit",
): { step: number; section: EditorSection } | undefined {
  if (basicsFields.some((field) => errors[field]))
    return { step: 0, section: "details" };
  if (scheduleFields.some((field) => errors[field]))
    return { step: 1, section: "details" };
  if (errors.lineup) return { step: 0, section: "lineup" };
  if (errors.ticketingMode || errors.externalTicketUrl || errors.ticketTypes || errors.organizerAbsorbsServiceFee || errors.vatPercentage)
    return { step: 2, section: "tickets" };
  if (errors.status || errors.publishAt)
    return { step: 2, section: mode === "edit" ? "details" : "tickets" };
  return undefined;
}
