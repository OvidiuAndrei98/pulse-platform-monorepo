import type { components } from "@packages/api-client/schema";
import { filterCampaigns, type CampaignFilter } from "../dashboard/financialStudio";
import { productToday, shiftCalendarDay } from "../events/discoveryFilters";

type Plan = components["schemas"]["PromotionPlanResponse"];
type Campaign = components["schemas"]["PromotionCampaignResponse"];
type Edition = Pick<components["schemas"]["EventResponse"], "status" | "endTime">;

/** Match the server's full local-day intervals. The ending midnight is exclusive. */
export function studioPromotionEligibility(
  event: Edition | undefined,
  plans: readonly Pick<Plan, "days" | "id">[] | null | undefined,
  now = Date.now(),
) {
  if (!event) return "missing";
  if (event.status !== "published") return "unpublished";
  const end = Date.parse(event.endTime);
  if (!Number.isFinite(end)) return "missing";
  if (end <= now) return "ended";
  if (!plans?.length) return "catalog";
  const today = productToday(new Date(now));
  const finalDay = productToday(new Date(end));
  const weekday = new Date(today).getUTCDay();
  for (const plan of plans) {
    if (!Number.isSafeInteger(plan.days) || plan.days < 1 || plan.days > 365) continue;
    const offset = plan.id === "thu_sat" ? (4 - weekday + 7) % 7 : 0;
    if (shiftCalendarDay(today, offset + plan.days) <= finalDay) return null;
  }
  return "tooShort";
}

export function studioCampaignDays(
  campaign: Pick<Campaign, "startsAt" | "endsAt">,
  now = Date.now(),
) {
  const start = Date.parse(campaign.startsAt);
  const end = Date.parse(campaign.endsAt);
  if (!(start < end)) return [];
  const last = productToday(new Date(end - 1));
  const today = productToday(new Date(now));
  const days: { date: string; state: "elapsed" | "current" | "upcoming" }[] = [];
  for (let date = productToday(new Date(start)); date <= last; date = shiftCalendarDay(date, 1)) {
    days.push({
      date,
      state: date < today || end <= now ? "elapsed" : date > today || now < start ? "upcoming" : "current",
    });
  }
  return days;
}

type CampaignRow = Pick<Campaign, "status" | "eventTitle" | "eventId" | "startsAt" | "endsAt" | "impressionsCount" | "clicksCount">;

export function studioCampaigns<T extends CampaignRow>(
  campaigns: readonly T[],
  { search = "", status = "all", eventId, now = Date.now() }: {
    search?: string;
    status?: CampaignFilter;
    eventId?: string;
    now?: number;
  } = {},
) {
  const matches = filterCampaigns(
    eventId ? campaigns.filter((row) => row.eventId === eventId) : campaigns,
    "all",
    search,
  );
  const counts: Record<CampaignFilter, number> = {
    all: matches.length, active: 0, scheduled: 0, pending_payment: 0, completed: 0, cancelled: 0,
  };
  for (const row of matches) counts[row.status]++;
  const rows = status === "all" ? matches : matches.filter((row) => row.status === status);
  const active = rows.filter((row) =>
    row.status === "active" && Date.parse(row.startsAt) <= now && now < Date.parse(row.endsAt));
  let next: T | undefined;
  let impressions = 0;
  let clicks = 0;
  for (const row of rows) {
    impressions += row.impressionsCount;
    clicks += row.clicksCount;
    if (row.status === "scheduled" && Date.parse(row.startsAt) > now &&
        (!next || Date.parse(row.startsAt) < Date.parse(next.startsAt))) next = row;
  }
  return { rows, counts, active, next, impressions, clicks, ctr: impressions ? clicks / impressions * 100 : null };
}

export function samePromotionOffer(quoted: Plan, catalog: readonly Plan[] | null | undefined) {
  return !!catalog?.some((fresh) =>
    fresh.id === quoted.id && fresh.placement === quoted.placement && fresh.days === quoted.days &&
    fresh.amountRon === quoted.amountRon && fresh.reservationSeconds === quoted.reservationSeconds &&
    fresh.acceptsExpectedTotal === quoted.acceptsExpectedTotal);
}
