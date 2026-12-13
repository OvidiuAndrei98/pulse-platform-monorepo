import { isDashboardEventLive } from "../events/dashboardFeatured";
import type { WardrobeListFilters } from "../wardrobe/model";
import {
  isPastDashboardEvent,
  isUpcomingDashboardEvent,
  parseDashboardEventFilter,
} from "../events/dashboardEvents";
import { productMidnight, productToday, shiftCalendarDay } from "../events/discoveryFilters";

export type StudioEventsTab = "active" | "drafts" | "past";
export type StudioWardrobeView = "stored" | "history" | "unclaimed";
export type StudioFilterValues = Readonly<Record<string, string>>;
export type StudioFilterGroup = {
  key: string;
  label: string;
  options: readonly { value: string; label: string }[];
};

export function studioHistoryGroups(
  language: string,
  gates?: readonly { id: string; name: string }[],
  archived = false,
): [StudioFilterGroup, StudioFilterGroup, ...StudioFilterGroup[]] {
  const ro = language.startsWith("ro");
  return [
    {
      key: "scope",
      label: ro ? "Echipa" : "Team",
      options: [
        { value: "", label: ro ? "Toată echipa" : "Everyone" },
        { value: "mine", label: ro ? "Scanările mele" : "My scans" },
      ],
    },
    {
      key: archived ? "midnight" : "minutes",
      label: ro ? "Ora intrării" : "Entry time",
      options: [
        { value: "", label: ro ? "Toată noaptea" : "All night" },
        ...(archived ? [
          { value: "before", label: ro ? "Înainte de 00:00" : "Before 00:00" },
          { value: "after", label: ro ? "De la 00:00" : "After 00:00" },
        ] : [
          { value: "60", label: ro ? "Ultima oră" : "Last hour" },
          { value: "15", label: ro ? "Ultimele 15 min" : "Last 15 min" },
        ]),
      ],
    },
    ...(gates?.length ? [{
      key: "gateId",
      label: ro ? "Poartă" : "Gate",
      options: [
        { value: "", label: ro ? "Toate porțile" : "All gates" },
        ...gates.map(gate => ({ value: gate.id, label: gate.name })),
        { value: "unassigned", label: ro ? "Fără poartă asociată" : "No named gate" },
      ],
    }] : []),
  ];
}

export type StudioHistoryCriteria = {
  values: StudioFilterValues;
  scope: "all" | "mine";
  range: { from?: string; until?: string; gateId?: string; midnight?: "before" | "after" };
};

/** Match the check-in sheet while keeping the legacy two controls for single-station events. */
export function studioCheckInGroups(language: string, page?: {
  gates?: readonly { id: string; name: string }[];
  archived?: boolean;
}) {
  const [scope, time, gate] = studioHistoryGroups(language, page?.gates, page?.archived);
  return gate ? [gate, scope, time] : [scope, time];
}

/** Snapshot the half-open UTC window on Apply or Refresh. Cursors and retries reuse it. */
export function studioHistoryCriteria(values: StudioFilterValues, now = Date.now()): StudioHistoryCriteria {
  const scope = values.scope === "mine" ? "mine" : "all";
  const midnight = values.midnight === "before" || values.midnight === "after" ? values.midnight : undefined;
  const minutes = !midnight && (values.minutes === "60" || values.minutes === "15") ? values.minutes : undefined;
  const gateId = values.gateId;
  const gate: StudioFilterValues = gateId && (gateId === "unassigned" || /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(gateId)) ? { gateId } : {};
  const applied: Record<string, string> = { ...gate };
  if (scope === "mine") applied.scope = scope;
  if (minutes) applied.minutes = minutes;
  if (midnight) applied.midnight = midnight;
  return {
    scope,
    values: applied,
    range: minutes
      ? {
          ...gate,
          from: new Date(now - Number(minutes) * 60_000).toISOString(),
          until: new Date(now).toISOString(),
        }
      : midnight ? { ...gate, midnight } : gate,
  };
}

export function changeHistoryScope(
  criteria: StudioHistoryCriteria,
  scope: StudioHistoryCriteria["scope"],
): StudioHistoryCriteria {
  const values = changeStudioFilter(criteria.values, "scope", scope === "all" ? "" : scope);
  return { ...criteria, scope, values };
}

export function studioWardrobeFilterGroups(
  view: StudioWardrobeView,
  language: string,
  zones: readonly { id: string; name: string }[],
): StudioFilterGroup[] {
  const ro = language.startsWith("ro");
  const option = (value: string, en: string, romanian: string) => ({ value, label: ro ? romanian : en });
  const all = option("", "All", "Toate");
  const history = view === "history";
  const groups: StudioFilterGroup[] = history
    ? [
        {
          key: "activity",
          label: ro ? "Activitate" : "Activity",
          options: [all, option("drop", "Drop off", "Depunere"), option("pickup", "Pick up", "Ridicare")],
        },
        {
          key: "outcome",
          label: ro ? "Rezultat" : "Outcome",
          options: [
            all,
            option("completed", "Completed", "Finalizată"),
            option("cancelled", "Cancelled", "Anulată"),
          ],
        },
      ]
    : [
        {
          key: "zoneId",
          label: ro ? "Zonă" : "Zone",
          options: [
            option("", "All zones", "Toate zonele"),
            ...zones.map(({ id, name }) => ({ value: id, label: name })),
          ],
        },
        {
          key: "item",
          label: ro ? "Obiect" : "Item",
          options: [
            all,
            option("coat", "Coats", "Geci"),
            option("bag", "Bags", "Genți"),
            option("backpack", "Backpacks", "Rucsacuri"),
          ],
        },
      ];
  if (view === "stored")
    groups.push({
      key: "status",
      label: ro ? "Stare" : "Status",
      options: [all, option("stored", "Stored", "Depozitat"), option("reserved", "Reserved", "Rezervat")],
    });
  if (view !== "unclaimed")
    groups.push({
      key: "minutes",
      label: history ? (ro ? "Interval" : "Time") : ro ? "Depozitare" : "Stored",
      options: [
        option("", "Any time", "Oricând"),
        option("60", "Last hour", "Ultima oră"),
        option("15", "Last 15 min", "Ultimele 15 min"),
      ],
    });
  return groups;
}

/** Match the active view and its cursor. Never reuse inventory scope for the audit log. */
export function studioWardrobeCriteria(
  view: StudioWardrobeView,
  q: string,
  values: StudioFilterValues,
  cursor?: string,
): WardrobeListFilters {
  const { minutes, activity, outcome, status, item, zoneId } = values;
  const period = minutes === "60" ? 60 : minutes === "15" ? 15 : undefined;
  if (view === "history")
    return {
      history: true,
      q,
      auditBefore: cursor,
      minutes: period,
      activity: activity === "drop" || activity === "pickup" ? activity : undefined,
      outcome: outcome === "completed" || outcome === "cancelled" ? outcome : undefined,
    };
  return {
    history: false,
    q,
    zoneId,
    before: cursor,
    unclaimed: view === "unclaimed",
    item: item === "coat" || item === "bag" || item === "backpack" ? item : undefined,
    minutes: view === "stored" ? period : undefined,
    status: view === "stored" && (status === "reserved" || status === "stored") ? status : undefined,
  };
}

/** Unset groups never count towards the badge or constrain another group. */
export function changeStudioFilter(
  values: StudioFilterValues,
  key: string,
  value: string,
): StudioFilterValues {
  const next = { ...values };
  if (key === "period" && value !== "custom") {
    delete next.from;
    delete next.to;
  }
  if (value) next[key] = value;
  else delete next[key];
  return next;
}

export function studioFilterSelection(groups: readonly StudioFilterGroup[], values: StudioFilterValues) {
  return groups.flatMap(({ key, options }) => {
    const option = options.find((item) => item.value && item.value === values[key]);
    return option ? [{ key, ...option }] : [];
  });
}

/** Keep identifiers as strings. A space between a series and number is optional. */
export function normalizeStudioSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/([a-z]) (?=\d)/g, "$1");
}

export function parseStudioEventFilter(value: unknown): { tab: StudioEventsTab; values: StudioFilterValues } {
  switch (parseDashboardEventFilter(value)) {
    case "draft":
      return { tab: "drafts", values: {} };
    case "completed":
      return { tab: "past", values: {} };
    case "upcoming":
      return { tab: "active", values: { when: "upcoming" } };
    case "published":
      return { tab: "active", values: { publication: "published" } };
    case "scheduled":
      return { tab: "active", values: { publication: "scheduled" } };
    default:
      return { tab: value === "past" || value === "drafts" ? value : "active", values: {} };
  }
}

type StudioEvent = {
  id: string;
  title: string;
  locationName?: string;
  city?: string;
  status: string;
  startTime: string;
  endTime: string;
  updatedAt?: string;
};

export function studioEventFilterGroups(
  tab: StudioEventsTab,
  language: string,
  events: readonly StudioEvent[] = [],
): StudioFilterGroup[] {
  const ro = language.startsWith("ro");
  const all = { value: "", label: ro ? "Toate" : "All" };
  const anyTime = { value: "", label: ro ? "Oricând" : "Any time" };
  const week = { value: "week", label: ro ? "Săptămâna asta" : "This week" };
  const month = { value: "month", label: ro ? "Luna asta" : "This month" };
  if (tab === "drafts") {
    const groups: StudioFilterGroup[] = [];
    // Older editions do not have a recorded edit. Never substitute the creation date.
    if (
      events.some((event) => event.status === "draft" && Number.isFinite(Date.parse(event.updatedAt ?? "")))
    ) {
      groups.push({
        key: "edited",
        label: ro ? "Ultima editare" : "Last edited",
        options: [anyTime, week, month],
      });
    }
    groups.push({
      key: "venue",
      label: ro ? "Locație" : "Venue",
      options: [
        all,
        { value: "added", label: ro ? "Adăugată" : "Added" },
        { value: "missing", label: ro ? "Lipsește" : "Missing" },
      ],
    });
    return groups;
  }
  if (tab === "past")
    return [
      {
        key: "status",
        label: ro ? "Starea evenimentului" : "Event status",
        options: [
          all,
          { value: "completed", label: ro ? "Încheiate" : "Completed" },
          { value: "cancelled", label: ro ? "Anulate" : "Cancelled" },
        ],
      },
      {
        key: "ended",
        label: ro ? "Încheiere" : "Ended",
        options: [anyTime, month, { value: "lastMonth", label: ro ? "Luna trecută" : "Last month" }],
      },
    ];
  return [
    {
      key: "when",
      label: ro ? "Când" : "When",
      options: [
        all,
        { value: "live", label: ro ? "Acum" : "Live now" },
        { value: "upcoming", label: ro ? "Urmează" : "Upcoming" },
      ],
    },
    {
      key: "publication",
      label: ro ? "Publicare" : "Publication",
      options: [
        all,
        { value: "published", label: ro ? "Publicate" : "Published" },
        { value: "scheduled", label: ro ? "Programate" : "Scheduled" },
      ],
    },
    {
      key: "date",
      label: ro ? "Dată" : "Date",
      options: [{ value: "", label: ro ? "Orice dată" : "Any date" }, week, month],
    },
  ];
}

/** Half-open calendar periods in the product time zone, even across a DST change. */
function periodBounds(period: string | undefined, now: number) {
  if (!period) return;
  const today = productToday(new Date(now));
  const monthStart = today.slice(0, 7) + "-01";
  let first: string, after: string;
  if (period === "week") {
    const day = new Date(today + "T12:00:00Z").getUTCDay() || 7;
    first = shiftCalendarDay(today, 1 - day);
    after = shiftCalendarDay(first, 7);
  } else if (period === "month") {
    first = monthStart;
    after = shiftCalendarDay(first, 32).slice(0, 7) + "-01";
  } else if (period === "lastMonth") {
    first = shiftCalendarDay(monthStart, -1).slice(0, 7) + "-01";
    after = monthStart;
  } else return;
  return { start: Date.parse(productMidnight(first)), end: Date.parse(productMidnight(after)) };
}

export function studioEventTab(event: StudioEvent, now: number): StudioEventsTab {
  if (event.status === "draft") return "drafts";
  if (event.status === "cancelled" || isPastDashboardEvent(event, now)) return "past";
  return "active";
}

/** Call with a single authorized catalog, before any render limits. */
export function filterStudioEvents<T extends StudioEvent>(
  events: readonly T[],
  tab: StudioEventsTab,
  query: string,
  values: StudioFilterValues,
  now: number,
): T[] {
  const term = normalizeStudioSearch(query);
  const period = periodBounds(
    tab === "drafts" ? values.edited : tab === "past" ? values.ended : values.date,
    now,
  );
  const timestamp = (event: T) =>
    Date.parse(tab === "drafts" ? (event.updatedAt ?? "") : tab === "past" ? event.endTime : event.startTime);
  const filtered = events.filter((event) => {
    if (studioEventTab(event, now) !== tab) return false;
    if (
      term &&
      ![event.title, event.locationName, event.city, event.id].some(
        (field) => field && normalizeStudioSearch(field).includes(term),
      )
    )
      return false;
    if (period) {
      const time = timestamp(event);
      if (!(time >= period.start && time < period.end)) return false;
    }
    if (tab === "drafts") {
      const hasVenue = Boolean(event.locationName?.trim());
      return !values.venue || values.venue === (hasVenue ? "added" : "missing");
    }
    if (tab === "past") {
      if (values.status === "completed") return event.status === "completed" || event.status === "published";
      return !values.status || event.status === values.status;
    }
    if (values.publication && event.status !== values.publication) return false;
    if (values.when === "live") return isDashboardEventLive(event, now);
    if (values.when === "upcoming") return isUpcomingDashboardEvent(event, now);
    return true;
  });
  return filtered.sort((a, b) => {
    const liveFirst = Number(isDashboardEventLive(b, now)) - Number(isDashboardEventLive(a, now));
    const timeA = timestamp(a),
      timeB = timestamp(b);
    const knownFirst = Number(Number.isFinite(timeB)) - Number(Number.isFinite(timeA));
    return (
      liveFirst ||
      knownFirst ||
      (tab === "active" ? timeA - timeB : timeB - timeA) ||
      a.id.localeCompare(b.id)
    );
  });
}
