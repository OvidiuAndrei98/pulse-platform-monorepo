import { totalItems, type Deposit, type Overview, type WardrobeListFilters, type Zone } from "./model";

// Keep searches and later list pages focused on their results. The zone
// picker can display an empty zone, even if a deposit filter would exclude it.
export function withWardrobePlaces(filters: WardrobeListFilters, phone: boolean): WardrobeListFilters {
  const places =
    phone &&
    !filters.history &&
    !filters.unclaimed &&
    !filters.before &&
    !filters.q?.trim() &&
    !filters.minutes &&
    !filters.status &&
    !filters.item;
  return places ? { ...filters, places } : filters;
}

const pageSize = 25;
type Active = "stored" | "reserved";
type PlaceState = Active | "free" | "closed";

/** Unfiltered occupancy always comes from one overview. On older APIs only
 * reconstruct a zone if its distinct active labels cover the entire count. */
export function wardrobePlaceGrid(overview: Overview, zone: Zone, page: string) {
  const label = (n: number) => zone.prefix + String(n).padStart(3, "0");
  const active = new Map<number, Active>();
  const rows = new Map<number, Deposit>();
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= zone.capacity;
  const snapshot = zone.storedNumbers !== undefined || zone.reservedNumbers !== undefined;
  if (snapshot) {
    if (!Array.isArray(zone.storedNumbers) || !Array.isArray(zone.reservedNumbers)) return;
    for (const status of ["stored", "reserved"] as const) {
      for (const n of status === "stored" ? zone.storedNumbers : zone.reservedNumbers) {
        if (!valid(n) || active.has(n)) return;
        active.set(n, status);
      }
    }
  }
  let items = 0;
  for (const row of overview.deposits) {
    if (
      row.eventId !== overview.eventId ||
      row.zoneId !== zone.id ||
      (row.status !== "stored" && row.status !== "reserved")
    )
      continue;
    const n = Number(row.number.slice(zone.prefix.length));
    if (!valid(n) || row.number !== label(n) || rows.has(n)) return;
    if (snapshot && active.get(n) !== row.status) return;
    rows.set(n, row);
    active.set(n, row.status);
    if (row.status === "stored") items += totalItems(row.remaining);
  }
  if (active.size !== zone.occupied) return;
  const ranges = Array.from({ length: Math.ceil(zone.capacity / pageSize) }, (_, index) => {
    const first = index * pageSize + 1;
    const last = Math.min(first + pageSize - 1, zone.capacity);
    return { value: String(index), label: label(first) + " – " + label(last), first, last };
  });
  const range = ranges.find((option) => option.value === page) ?? ranges[0];
  if (!range) return;
  const vacant = zone.enabled && overview.accepting ? "free" : "closed";
  const places = Array.from({ length: range.last - range.first + 1 }, (_, index) => {
    const number = range.first + index;
    const state: PlaceState = active.get(number) ?? vacant;
    return { number: label(number), state, row: rows.get(number) };
  });
  const reserved = Array.from(active.values()).filter((status) => status === "reserved").length;
  const length = label(zone.capacity).length;
  const legend: { state: PlaceState; count: number }[] = [{ state: "stored", count: active.size - reserved }];
  if (reserved) legend.push({ state: "reserved", count: reserved });
  legend.push({ state: vacant, count: zone.capacity - active.size });
  return {
    places,
    ranges,
    range,
    legend,
    columns: length <= 4 ? 5 : length <= 6 ? 4 : length <= 8 ? 3 : 2,
    items:
      zone.storedItems ??
      (overview.zones.length === 1 ? overview.storedItems : undefined) ??
      (rows.size === active.size ? items : undefined),
  };
}

export function wardrobePlaceText(ro: boolean) {
  return {
    title: ro ? "Obiecte depozitate" : "Stored items",
    find: ro ? "Caută o depozitare" : "Find a deposit",
    search: ro ? "Nume sau numărul locului" : "Name or place number",
    range: ro ? "Locuri" : "Places",
    zone: ro ? "Zonă" : "Zone",
    unavailable: ro ? "Harta locurilor nu este disponibilă." : "The place map is unavailable.",
    found: (count: number) =>
      ro
        ? count === 1
          ? "O depozitare găsită"
          : count + " depozitări găsite"
        : count === 1
          ? "1 deposit found"
          : count + " deposits found",
    items: (count: number) =>
      count + (ro ? (count === 1 ? " obiect" : " obiecte") : count === 1 ? " item" : " items"),
    state: (status: PlaceState, count = 1) => {
      if (!ro) return status === "stored" ? "occupied" : status;
      const singular = { stored: "ocupat", reserved: "rezervat", free: "liber", closed: "închis" };
      const plural = { stored: "ocupate", reserved: "rezervate", free: "libere", closed: "închise" };
      return (count === 1 ? singular : plural)[status];
    },
  };
}
