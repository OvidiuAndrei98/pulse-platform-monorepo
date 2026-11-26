import { productToday, shiftCalendarDay } from "../events/discoveryFilters";

export function promotionDates(plan: { id: string; days: number }, eventEnd: string, now = new Date()) {
  const endsAt = new Date(eventEnd);
  if (!Number.isFinite(endsAt.getTime()) || !Number.isInteger(plan.days) || plan.days < 1) return [];
  const today = productToday(now);
  const lastDay = productToday(endsAt);
  const result: string[] = [];
  for (let offset = 0; offset < 90; offset++) {
    const start = shiftCalendarDay(today, offset);
    if (shiftCalendarDay(start, plan.days) > lastDay) break;
    if (plan.id === "thu_sat" && new Date(start).getUTCDay() !== 4) continue;
    result.push(start);
  }
  return result;
}
