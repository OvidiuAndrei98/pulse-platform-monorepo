import test from "node:test";
import assert from "node:assert/strict";
import { STUDIO_DOCUMENTS_PATH, studioRevenue } from "../src/studio/finance";

test("the organizer subtotal uses integer bani, subtracting customer refunds and platform fees exactly once", () => {
  const rows = [
    { grossCollectedBani: 500_031, refundedBani: 0, platformFeeBani: 31_350, refundsNeedingAttention: 0 },
    { grossCollectedBani: 30_469, refundedBani: 0, platformFeeBani: 3_350, refundsNeedingAttention: 0 },
  ];
  assert.deepEqual(studioRevenue(rows), {
    grossCollectedBani: 530_500, refundedBani: 0, platformFeeBani: 34_700, beforeProcessorBani: 495_800,
    ticketValueBani:null, returnedFeeBani:null, processorFeeBani: null, estimatedPayoutBani: null,
  });
  assert.equal(studioRevenue([{ ...rows[0]!, refundedBani: 2_101 }]).beforeProcessorBani, 466_580);
  assert.equal(studioRevenue([{ ...rows[0]!, refundsNeedingAttention: 1 }]).beforeProcessorBani, null);
});

test("missing amounts in older financial responses remain unknown", () => {
  const old = { platformFeeBani: 0, refundsNeedingAttention: 0 };
  assert.equal(studioRevenue([old]).grossCollectedBani, null);
  assert.equal(studioRevenue([old]).beforeProcessorBani, null);
  assert.equal(studioRevenue([{ ...old, grossCollectedBani: 100 }]).refundedBani, null);
  assert.equal(STUDIO_DOCUMENTS_PATH, "/dashboard/finance/documents/search");
});
