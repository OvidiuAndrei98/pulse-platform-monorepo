import test from "node:test";
import assert from "node:assert/strict";
import { stripeAccess } from "../src/dashboard/financialStudio";
import { checkoutTotals } from "../src/checkout/totals";
import {
  emptyRefundDraft,
  refundDecision,
  refundLines,
  studioRevenue,
  type RefundQuote,
} from "../src/studio/finance";

test("checkout preview matches the order basis after discounts and preserves ticket overrides", () => {
  for (const [priceRon, qty, discount, expected] of [
    [100, 1, 0, 700],
    [50, 2, 0, 700],
    [100, 2, 0, 1250],
    [100, 4, 0, 2350],
    [99, 1, 0, 695],
    [100, 1, 20, 590],
    [0, 3, 0, 0],
  ] as const) {
    const event = { ticketTypes: [{ id: "ticket", priceRon }] };
    const quote = checkoutTotals(event, { ticket: qty }, discount);
    assert.equal(Math.round(quote.fee * 100), expected);
    assert.equal(
      checkoutTotals({ ...event, organizerAbsorbsServiceFee: true }, { ticket: qty }, discount).fee,
      0,
    );
  }
  const override = {
    commissionRateBps: 225,
    commissionPerTicketBani: 65,
    ticketTypes: [{ id: "t", priceRon: 50 }],
  };
  assert.equal(checkoutTotals(override, { t: 2 }).fee, 3.55);
  assert.equal(
    checkoutTotals({ ...override, commissionPerTicketBani: 0, commissionPerOrderBani: 65 }, { t: 2 }).fee,
    2.9,
  );
});

const quote: RefundQuote = {
  orderId: "id",
  eventTitle: "Show",
  tickets: 2,
  eligible: true,
  revision: "v1",
  grossBani: 10700,
  feeBani: 700,
  customerReturnedBani: 10700,
  shortfallBani: 0,
  responsibility: "spottr",
  source: "studio",
  reason: "requested",
  customerStatus: "succeeded",
  feeStatus: "waiting_cost",
  history: [],
  costBani: 261,
  paymentReference: "internal-only",
};

test("refund requires approval and only administrators can attach processing evidence", () => {
  const draft = {
    ...emptyRefundDraft,
    reason: "review",
    evidence: "report-line",
    payer: "organizer" as const,
  };
  assert.equal(refundDecision(quote, draft, false), null);
  const approved = { ...draft, confirmed: true };
  assert.deepEqual(refundDecision(quote, approved, false), {
    reason: "review",
    revision: "v1",
    confirmed: true,
  });
  assert.equal(refundDecision(quote, approved, true), null);
  for (const cost of ["1.5", "-1", "2147483648", " "])
    assert.equal(refundDecision(quote, { ...approved, cost }, true), null);
  assert.deepEqual(refundDecision(quote, { ...approved, cost: "0" }, true), {
    reason: "review",
    revision: "v1",
    confirmed: true,
    evidence: "report-line",
    responsibility: "organizer",
    costBani: 0,
  });
  for (const ro of [true, false]) {
    assert.doesNotMatch(refundLines(quote, ro, false).join(" "), /internal-only|2[.,]61/);
    assert.match(refundLines(quote, ro, true).join(" "), /internal-only/);
  }
});

test("settlement reports only the retained fee against the organizer balance", () => {
  const row = {
    grossCollectedBani: 10700,
    ticketValueBani: 10000,
    refundedBani: 10700,
    platformFeeBani: 261,
    returnedFeeBani: 439,
    refundsNeedingAttention: 0,
  };
  assert.equal(studioRevenue([row]).beforeProcessorBani, -261);
  assert.equal(studioRevenue([row]).estimatedPayoutBani, null);
  assert.equal(studioRevenue([{ ...row, refundsNeedingAttention: 1 }]).beforeProcessorBani, null);
});

test("Stripe history remains available to verified organizers with suspended or incompatible accounts", () => {
  const profile = {
    verificationStatus: "approved" as const,
    isVerified: true,
    stripeAccountId: "acct_fixture",
    stripeChargesEnabled: true,
    stripePayoutsEnabled: true,
  };
  assert.equal(stripeAccess(undefined), "setup");
  assert.equal(stripeAccess({ ...profile, isVerified: false }), "setup");
  assert.equal(stripeAccess({ ...profile, verificationStatus: "pending" }), "setup");
  assert.equal(stripeAccess({ ...profile, stripeAccountId: undefined }), "setup");
  assert.equal(stripeAccess({ ...profile, stripeChargesEnabled: false }), "dashboard");
  assert.equal(stripeAccess({ ...profile, stripePayoutsEnabled: false }), "dashboard");
  assert.equal(stripeAccess({ ...profile, stripeReconnectRequired: true }), "dashboard");
  assert.equal(stripeAccess(profile), "ready");
});
