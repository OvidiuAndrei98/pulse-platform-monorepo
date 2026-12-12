import test from "node:test";
import assert from "node:assert/strict";
import {
  campaignMetrics,
  campaignPayment,
  campaignPeriod,
  filterCampaigns,
  invoiceSelection,
  invoiceSelectionIssue,
} from "@packages/app-core/dashboard/financialStudio";

test("A provider may suggest defaults on setup but never override a saved invoice series or VAT rate", () => {
  const options = {
    series: [{ name: "NEW", default: true }],
    vatRates: [{ name: "VAT", percentage: 21, default: true }],
  };
  const saved = { seriesName: "OLD", vatName: "VAT", vatPercentage: 19 };
  const selected = invoiceSelection(options, saved);
  assert.deepEqual(selected, saved);
  assert.equal(
    invoiceSelectionIssue(options, selected),
    "invoiceOptionsChanged",
  );
  assert.equal(
    invoiceSelectionIssue(options, { ...selected, seriesName: "NEW" }),
    "invoiceOptionsChanged",
  );
  assert.equal(
    invoiceSelectionIssue({ ...options, series: [] }, selected),
    "invoiceOptionsMissing",
  );
  const initial = invoiceSelection(options, {
    seriesName: "",
    vatName: "",
    vatPercentage: 0,
  });
  assert.deepEqual(initial, {
    seriesName: "NEW",
    vatName: "VAT",
    vatPercentage: 21,
  });
  assert.equal(invoiceSelectionIssue(options, initial), null);
});

test("CTR uses total clicks over impressions across campaigns; no impressions is not a measured zero", () => {
  const values = campaignMetrics(
    [
      { impressionsCount: 900, clicksCount: 90 },
      { impressionsCount: 100, clicksCount: 20 },
    ],
    "en",
  );
  assert.deepEqual(
    values.map((v) => v.value),
    ["1,000", "110", "11%"],
  );
  assert.equal(campaignMetrics([], "en")[2]?.value, "—");
  assert.equal(
    campaignMetrics([{ impressionsCount: 10, clicksCount: 0 }], "en")[2]?.value,
    "0%",
  );
});

test("Campaign filters preserve separate purchases for the same event, sort active first and respect diacritics", () => {
  const items = [
    { eventTitle: "Noapte în București", status: "pending_payment", id: 1 },
    { eventTitle: "Noapte în București", status: "active", id: 2 },
    { eventTitle: "Another event", status: "completed", id: 3 },
  ] as const;
  assert.deepEqual(
    filterCampaigns(items, "all", " in bucuresti ").map((c) => c.id),
    [2, 1],
  );
  assert.deepEqual(
    filterCampaigns(items, "pending_payment", "").map((c) => c.id),
    [1],
  );
  assert.deepEqual(
    items.map((c) => c.id),
    [1, 2, 3],
  );
});

test("The payment state is not decided by a success URL or by cancellation alone", () => {
  assert.equal(campaignPayment({ status: "cancelled" }), "unknown");
  assert.equal(
    campaignPayment({ status: "cancelled", invoiceStatus: "issued" }),
    "paid",
  );
  assert.equal(
    campaignPayment({ status: "cancelled", invoiceRefundStatus: "full" }),
    "refunded",
  );
  assert.equal(
    campaignPayment({ status: "active", invoiceRefundStatus: "partial" }),
    "partial",
  );
  assert.equal(
    campaignPayment({ status: "active", invoiceStatus: "failed" }),
    "paid",
  );
  assert.equal(campaignPayment({ status: "pending_payment" }), "pending");
});

test("A campaign spanning UTC midnight displays the actual local date once", () => {
  assert.equal(
    campaignPeriod(
      { startsAt: "2026-12-10T22:00:00Z", endsAt: "2026-12-11T21:59:59Z" },
      "en",
    ),
    "11 Dec 2026",
  );
});
