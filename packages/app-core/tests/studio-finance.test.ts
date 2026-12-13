import test from "node:test";
import assert from "node:assert/strict";
import { STUDIO_DOCUMENTS_PATH, studioRevenue, studioStripeAccount } from "../src/studio/finance";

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

test("Stripe setup respects company and agreement gates, then requires both capabilities", () => {
  const current = "current";
  const organization = { companyName: "Local QA", isVerified: true, verificationStatus: "approved" as const,
    organizerAgreementVersion: current, stripeChargesEnabled: true, stripePayoutsEnabled: true, stripeAccountId: "test" };
  const state = (changes: Partial<typeof organization>) => studioStripeAccount({ ...organization, ...changes }, current);
  assert.equal(studioStripeAccount(undefined, current).action, "company");
  for (const verificationStatus of ["pending", "rejected"] as const) {
    const account = studioStripeAccount({ ...organization, verificationStatus }, current);
    assert.equal(account.status, verificationStatus);
    assert.equal(account.linked, false);
  }
  assert.equal(state({ isVerified: false }).action, "company");
  assert.equal(state({ organizerAgreementVersion: "old" }).action, "agreement");
  assert.equal(state({ stripeAccountId: "" }).action, "connect");
  assert.equal(state({ stripePayoutsEnabled: false }).action, "resume");
  assert.equal(state({ stripeChargesEnabled: false }).action, "resume");
  assert.equal(state({}).action, "open");
  const legacy = studioStripeAccount({ ...organization, stripeReconnectRequired: true }, current);
  assert.equal(legacy.active, false);
  assert.equal(legacy.status, "reconnect");
  assert.equal(legacy.action, "open");
  assert.equal(legacy.access, "dashboard");
  assert.equal(state({ organizerAgreementVersion: "old" }).active, false);
});
