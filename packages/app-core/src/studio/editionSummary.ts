import type { ReadableSchema } from "@packages/api-client/schema-types";
import { getTicketAvailability } from "../checkout/ticketAvailability";
import { studioEventMetrics, type DashboardEventSummarySection } from "../events/dashboardEvents";
import type { Copy } from "../i18n/translate";
import { studioDateParts } from "./flow";

export type EditionSection = Exclude<DashboardEventSummarySection, "admin">;

export function isEditionSection(value: string | null | undefined): value is EditionSection {
  return value === "overview" || value === "lineup" || value === "tickets";
}

type Edition = Pick<ReadableSchema<"EventResponse">,
  "startTime" | "endTime" | "locationName" | "city" | "category" | "vibe" | "description" |
  "ticketTypes" | "lineup" | "stats" | "externalTicketUrl" | "status">;

export type EditionRow = {
  id: string;
  name: string;
  caption?: string;
  value?: string;
  details?: string;
};
export type EditionSummary = {
  title: string;
  action: string;
  poster?: string;
  heading?: string;
  metadata?: string;
  description?: string;
  metrics?: [label: string, value: string][];
  note?: string;
  rows?: EditionRow[];
  sales?: string;
};

const isCount = (value?: number): value is number =>
  value != null && Number.isSafeInteger(value) && value >= 0;

/** Both phone clients display the organizer's edition, in the venue time zone. */
export function editionSummary(
  event: Edition, section: EditionSection, language: string, t: Copy, now: number,
): EditionSummary {
  const { day, month, time } = studioDateParts(event.startTime, language);
  const poster = [event.locationName, [day, month].filter(Boolean).join(" "), time].filter(Boolean).join("    ·    ");
  if (section === "lineup") {
    return {
      title: t("mLineup"), action: t("summary.editLineup"), poster,
      heading: t("summary.runningOrder"),
      note: event.lineup?.length ? undefined : t("summary.noLineup"),
      // The server sorts artists by the organizer's running order, including sets after midnight.
      rows: event.lineup?.map(artist => ({
        id: artist.id, name: artist.name, caption: artist.stage, value: artist.performanceTime,
      })),
    };
  }
  const numbers = new Intl.NumberFormat(language.startsWith("ro") ? "ro-RO" : "en-GB");
  const count = (value?: number) => isCount(value) ? numbers.format(value) : "—";
  const { sold, capacity, interested, scanned } = studioEventMetrics(event);
  if (section === "overview") {
    return {
      title: t("summary.title"), action: t("mEdit"), poster, heading: t("summary.about"),
      metadata: [event.category, event.vibe, event.city].filter(Boolean).join("    ·    "),
      description: event.description,
      // Attendance estimates can include multiple tickets for a single holder. Going counts people.
      metrics: [
        [t("summary.going"), count(event.stats?.goingCount)],
        [t("summary.interested"), count(interested)],
        [t("admitted"), count(scanned)],
      ],
      note: t("summary.separate"),
    };
  }

  const title = t("mTypes");
  const action = t("summary.manageTickets");
  if (event.externalTicketUrl?.trim()) return { title, action, note: t("summary.external") };
  const tiers = event.ticketTypes ?? [];
  if (!tiers.length) return { title, action, note: t("summary.noTypes") };

  // The tier inventory counter includes active checkout holds. Only the event total
  // counts issued tickets. Report reserved capacity separately when they differ.
  const inventory = tiers.every(tier => isCount(tier.ticketsSold))
    ? tiers.reduce((sum, tier) => sum + tier.ticketsSold!, 0) : undefined;
  const remaining = capacity != null && inventory != null ? Math.max(0, capacity - inventory) : undefined;
  const onSale = event.status === "published" && now < Date.parse(event.endTime) &&
    tiers.every(tier => isCount(tier.ticketsSold) && getTicketAvailability(tier, now) === "available");
  const stamp = (value: string) => {
    const date = studioDateParts(value, language);
    return date.day + " " + date.month + ", " + date.time;
  };
  const windows = tiers.map(tier => Date.parse(tier.startSales) < Date.parse(tier.endSales)
    ? stamp(tier.startSales) + " – " + stamp(tier.endSales) : undefined);
  const sharedWindow = windows.every(value => value === windows[0]) ? windows[0] : undefined;
  const sales = sharedWindow ?? windows.map((value, i) => value && tiers[i]!.name + " · " + value)
    .filter(Boolean).join("\n");

  return {
    title, action, heading: onSale ? t("summary.onSale") : t("summary.tiers"),
    metrics: [
      [t("summary.sold"), count(sold)],
      [t("summary.remaining"), count(remaining)],
      [t("summary.capacity"), count(capacity)],
    ],
    rows: tiers.map((tier, i) => {
      const taken = tier.ticketsSold;
      const issued = tiers.length === 1 ? sold : inventory != null && inventory === sold ? taken : undefined;
      const caption = issued == null && isCount(taken)
        ? t("summary.reservedOf", { reserved: count(taken), capacity: count(tier.capacity) })
        : t("summary.soldOf", { sold: count(issued), capacity: count(tier.capacity) });
      return {
        id: tier.id, name: tier.name, caption,
        value: isCount(tier.priceRon) ? count(tier.priceRon) + " RON" : "—",
        details: [tier.description, windows[i], isCount(taken) && isCount(tier.capacity) &&
          t("summary.remaining") + " · " + count(Math.max(0, tier.capacity - taken))].filter(Boolean).join("\n"),
      };
    }),
    sales: sales ? sales + ". " + t("summary.local") : undefined,
  };
}
