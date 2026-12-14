import test from "node:test";
import assert from "node:assert/strict";
import { stripeAccess } from "../src/dashboard/financialStudio";
import { checkoutTotals } from "../src/checkout/totals";
import {
  emptyRefundDraft,
  refundDecision,
  refundControls,
  refundLines,
  refundNotice,
  studioRevenue,
  type RefundQuote,
} from "../src/studio/finance";

test("a confirmed full refund can still need review without being partial", () => {
  const full = { requiresAttention: true, refundStatus: "succeeded", customerTotalBani: 1205, refundedAmountBani: 1205 } as const;
  assert.equal(refundNotice(full), "refundAttention.fullReview");
  assert.equal(refundNotice({ ...full, requiresAttention: false }), "refundAttention.fullyRefunded");
  assert.equal(refundNotice({ ...full, refundStatus: "partial", refundedAmountBani: 1000 }), "refundAttention.stillPartial");
  assert.equal(refundNotice({ ...full, refundStatus: "partial", refundedAmountBani: 1000, requiresAttention: false }), "refundAttention.ticketsReturned");
  assert.equal(refundNotice({ ...full, refundStatus: "pending", refundedAmountBani: 0 }), "refundAttention.pendingReview");
  assert.equal(refundNotice({ ...full, refundStatus: "failed", refundedAmountBani: 0 }), "refundAttention.failedReview");
  for (const result of [
    { ...full, refundedAmountBani: 0 }, { ...full, refundedAmountBani: 1300 },
    { ...full, customerTotalBani: 0, refundedAmountBani: 0 },
    { ...full, refundStatus: "partial" as const }, { ...full, refundStatus: "none" as const, requiresAttention: false },
  ]) assert.equal(refundNotice(result), "refundAttention.checkDetails");
});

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

test("a processing report cannot authorize an application fee refund", () => {
  const draft = { ...emptyRefundDraft, confirmed:true, reason:"review", evidence:"report-line" };
  assert.equal(refundDecision(quote, draft, true), null);
  for (const ro of [true,false]) {
    assert.doesNotMatch(refundLines(quote, ro, false).join(" "), /internal-only|2[.,]61/);
    assert.match(refundLines(quote, ro, true).join(" "), /internal-only/);
  }
});

test("rescheduled order needs a fresh approval for the entire payment, with the original fee retained", () => {
  const q = { ...quote, refundKind:"rescheduled" as const, customerStatus:"none", refundBani:10700, customerReturnedBani:0, targetBani:0,
    originalStartTime:"2026-12-10T23:15:00Z", currentStartTime:"2026-12-20T23:15:00Z" };
  const draft = {...emptyRefundDraft, confirmed:true,reason:"date changed"};
  assert.equal(refundDecision(q,{...draft,confirmed:false},false),null);
  assert.equal(refundDecision(q,draft,true),null);
  assert.equal(refundDecision({...q,refundBani:10000},draft,false),null);
  assert.equal(refundDecision(q,draft,false)?.expectedRefundBani,10700);
  for(const ro of [true,false]) {
    const lines=refundLines(q,ro,false).join(" ");
    assert.match(lines,ro ? /Cerere primită, așteaptă aprobarea/ : /Request received, awaiting approval/);
    assert.doesNotMatch(refundLines({...q, eligible:false},ro,false).join(" "),/Cerere primită|Request received/);
    assert.match(lines,/11 .* → 21 .*107[.,]00 RON.*7[.,]00 RON.*-7[.,]00 RON/);
    assert.doesNotMatch(lines,/internal-only|2[.,]61/);
    assert.match(refundControls(q,ro).confirm,/Spottr/);
  }
});

test("a buyer cancellation confirms the ticket amount and never exposes a payer choice", () => {
  const q = { ...quote, refundKind: "buyer" as const, refundBani: 10000, targetBani:0, customerReturnedBani: 0 };
  const d = { ...emptyRefundDraft, confirmed: true, reason: "requested" };
  assert.equal(refundDecision(q,d,false)?.expectedRefundBani,10000);
  assert.equal(refundDecision({...q,refundBani:10700},d,false),null);
  assert.equal(refundDecision(q,d,true),null);
  assert.match(refundControls(q,true).confirm,/renunțarea/);
  assert.match(refundLines(q,true,false).join(" "),/100,00 RON.*7,00 RON/);
});

test("technical error and fee-only recovery require an explicit finance decision", () => {
  const q = { ...quote, refundKind: "technical" as const, refundBani: 10700, customerReturnedBani: 0 };
  const d = { ...emptyRefundDraft, confirmed: true, reason: "incident" };
  assert.equal(refundDecision(q,d,false),null);
  assert.equal(refundDecision(q,d,true),null);
  const approved = { ...d, evidence: "case-0001" };
  assert.deepEqual(refundDecision(q,approved,true),{confirmed:true,reason:d.reason,revision:q.revision,expectedRefundBani:10700,evidence:approved.evidence,technicalRefund:true,responsibility:"spottr"});
  const recovery = { ...q, resume:true,customerReturnedBani:10700 };
  assert.ok(refundDecision(recovery,approved,true));
  assert.match(refundControls(recovery,false).confirm,/only the remaining fee/);
  assert.equal(refundDecision({...recovery,customerReturnedBani:10500},approved,true),null);
  const canceled={...quote,source:"event_cancellation"};
  assert.equal(refundDecision(canceled,approved,true),null);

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
