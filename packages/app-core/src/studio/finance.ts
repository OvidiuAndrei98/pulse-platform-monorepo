import type { components, paths } from "@packages/api-client/schema";

type Schemas = components["schemas"];
export type StudioDocument = Schemas["StudioDocument"];
export type StudioDocumentQuery = Schemas["StudioDocumentQuery"];
export type StudioDocumentPage = Schemas["StudioDocumentPage"];
export const STUDIO_DOCUMENTS_PATH = "/dashboard/finance/documents/search" satisfies keyof paths;

type Revenue = Pick<Schemas["OrganizerFinanceEventResponse"],
  "grossCollectedBani" | "refundedBani" | "platformFeeBani" | "refundsNeedingAttention">;

function sumBani(rows: readonly Revenue[], key: keyof Revenue) {
  let total = 0;
  for (const row of rows) {
    const value = row[key];
    if (value == null || !Number.isSafeInteger(value) || value < 0) return null;
    total += value;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
}

/** Call with the complete matching event set. Never deduct invoice service
 * fees a second time or treat an unreported processor cost as zero. */
export function studioRevenue(rows: readonly Revenue[]) {
  const grossCollectedBani = sumBani(rows, "grossCollectedBani");
  const refundedBani = sumBani(rows, "refundedBani");
  const platformFeeBani = sumBani(rows, "platformFeeBani");
  const beforeProcessorBani = grossCollectedBani == null || refundedBani == null ||
    refundedBani > grossCollectedBani || platformFeeBani == null || rows.some(row => row.refundsNeedingAttention > 0)
    ? null : grossCollectedBani - refundedBani - platformFeeBani;
  // The order ledger does not record Stripe's processor fees or bank payouts.
  return {
    grossCollectedBani, refundedBani, platformFeeBani, beforeProcessorBani,
    processorFeeBani: null, estimatedPayoutBani: null,
  };
}
