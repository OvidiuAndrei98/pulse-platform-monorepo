import type { components } from "@packages/api-client/schema";
import { normalizeStudioSearch, type StudioFilterValues } from "./filters";

type Invitation = components["schemas"]["InvitationTicketResponse"];
type Promo = components["schemas"]["PromoCodeResponse"];

export function invitationBatches(rows: readonly Invitation[]) {
  const groups = new Map<string, Invitation[]>();
  for (const row of rows) {
    const key = row.batchId || row.id;
    const items = groups.get(key);
    if (items) items.push(row);
    else groups.set(key, [row]);
  }
  return Array.from(groups, ([id, items]) => ({
    id,
    label: items[0]!.label,
    ticketType: items[0]!.ticketType,
    items: items.sort((a, b) => a.batchIndex - b.batchIndex),
  }));
}

export function filterInvitations(rows: readonly Invitation[], values: StudioFilterValues, query: string, general: string) {
  const search = normalizeStudioSearch(query);
  return rows.filter(row => {
    const type = row.ticketType || general;
    return (!values.status || values.status === row.status) && (!values.tier || values.tier === type) &&
      (!search || normalizeStudioSearch(row.label + " " + type).includes(search));
  });
}

export function promoPhase(row: Promo, now = Date.now()) {
  if (!row.active || (row.endsAt && Date.parse(row.endsAt) <= now) ||
      (row.maxRedemptions != null && row.redemptionsCount >= row.maxRedemptions)) return "mClosed";
  return row.startsAt && Date.parse(row.startsAt) > now ? "mPending" : "mActive";
}

export function filterPromos(rows: readonly Promo[], values: StudioFilterValues, query: string) {
  const search = normalizeStudioSearch(query);
  const now = Date.now();
  return rows.filter(row => (!values.status || values.status === promoPhase(row, now)) &&
    (!values.usage || values.usage === (row.redemptionsCount ? "mUsed" : "mUnused")) &&
    (!search || normalizeStudioSearch(row.code).includes(search)));
}

export const phaseLabel = { mActive: "mCodeActive", mClosed: "mCodeClosed", mPending: "mPending" } as const;

export function invitationResults(items: readonly Invitation[], filters: StudioFilterValues, query: string, general: string) {
  const rows = filterInvitations(items, filters, query, general);
  const metrics = [
    ["mIssue", rows.length],
    ["mUsed", rows.filter(row => row.status === "used").length],
    ["mActive", rows.filter(row => row.status === "active").length],
  ] as const;
  return { batches: invitationBatches(rows), metrics };
}

export function promoResults(items: readonly Promo[], filters: StudioFilterValues, query: string) {
  const rows = filterPromos(items, filters, query);
  const uses = rows.reduce((sum, row) => sum + row.redemptionsCount, 0);
  const limit = rows.every(row => row.maxRedemptions != null)
    ? rows.reduce((sum, row) => sum + (row.maxRedemptions ?? 0), 0) : undefined;
  const metrics = [
    ["mCodes", rows.length],
    ["mActive", rows.filter(row => promoPhase(row) === "mActive").length],
    ["mUses", limit == null ? uses : uses + " / " + limit],
  ] as const;
  return { rows, metrics };
}

// Paginate batches as units. Inside a batch only the individual ticket rows
// are paged, so exports and bulk actions still use the full filtered batch.
export function guestPage<T>(items: readonly T[], requested: number) {
  const size = 8;
  const total = items.length;
  const pages = Math.ceil(total / size);
  const index = Math.max(0, Math.min(requested, pages - 1));
  const start = index * size;
  const end = Math.min(start + size, total);
  return { index, pages, total, start, end, items: items.slice(start, end) };
}

export type GuestPage = Omit<ReturnType<typeof guestPage>, "items">;
