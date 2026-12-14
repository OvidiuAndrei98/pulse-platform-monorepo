import { strict as assert } from "node:assert";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import {
  PaymentFeed, paymentDate, paymentFields, paymentFilters, type StudioPayment, type StudioPaymentPage,
} from "../src/studio/payments";

const row: StudioPayment = {
  orderId: "e0d5b561-0000-4000-8000-000000000001", eventTitle: "Night", eventId: "ev",
  ticketCount: 1, purchasedAt: "2026-11-30T22:00:00Z", updatedAt: "2026-12-01T22:00:00Z",
  platformFeeBani: 90, customerTotalBani: 1205, refundedAmountBani: 0, stripeRefundStatus: "none", status: "paid",
};
const page = { items: [row], nextCursor: "A", total: 100000 };

test("Studio shows a refund entry for paid orders and approval for a date change, never a second refund", () => {
  assert.equal(paymentFields(row, "ro").refundAction, "start");
  assert.equal(paymentFields({ ...row, status: "review", operationStatus: "requested" }, "ro").refundAction, "approve");
  for (const status of ["refunded", "partial", "processing", "review"] as const) {
    assert.equal(paymentFields({ ...row, status }, "en").refundAction, "details");
  }
  assert.equal(paymentFields({ ...row, refundedAmountBani: 1205 }, "ro").refundAction, "details");
  assert.equal(paymentFields({ ...row, stripeRefundStatus: "pending" }, "ro").refundAction, "details");
});

test("reschedule requests require approval, and completed refunds may still need a fee review", () => {
  const request = paymentFields({ ...row, status: "review", operationStatus: "requested" }, "ro");
  assert.equal(request.status, "Reprogramare");
  assert.equal(request.reviewNotice, "refundAttention.rescheduleRequest");
  assert.equal(request.canReconcile, false);
  assert.equal(request.refund, false);
  const fees = paymentFields({ ...row, status: "review", stripeRefundStatus: "succeeded", refundedAmountBani: row.customerTotalBani }, "en");
  assert.equal(fees.reviewNotice, "refundAttention.fullReview");
  assert.equal(fees.canReconcile, true);
  assert.equal(paymentFields(row, "en").canReconcile, false);
});

test("server pages replace the current rows, back uses the correct boundary, scope always wins", async () => {
  const calls: (string | undefined)[] = [];
  const feed = new PaymentFeed(async body => {
    calls.push(body.cursor);
    assert.equal(body.limit, 25);
    assert.equal(body.eventId, "ev");
    if (!body.cursor) return page;
    return { items: [{ ...row, orderId: body.cursor }], nextCursor: body.cursor === "A" ? "B" : undefined };
  }, "ev");
  feed.apply({ eventId: "other" });
  await wait(0);
  feed.next(); feed.next();
  await wait(0);
  feed.next();
  await wait(0);
  assert.deepEqual(feed.getSnapshot().page?.items.map(r => r.orderId), ["B"]);
  assert.equal(feed.getSnapshot().total, 100000);
  feed.next(); feed.previous();
  await wait(0);
  assert.equal(feed.getSnapshot().page?.items[0]?.orderId, "A");
  feed.previous();
  await wait(0);
  assert.deepEqual(calls, [undefined, "A", "B", "A", undefined]);
});

test("cancelled responses cannot replace newer data, typing debounces, unmount stops requests", async () => {
  let late!: (p: StudioPaymentPage) => void;
  let calls = 0;
  const feed = new PaymentFeed(async (body, signal) => {
    calls++;
    if (!body.query) return new Promise<StudioPaymentPage>(resolve => { late = resolve; });
    assert.equal(body.query, "Night");
    assert.equal(signal.aborted, false);
    return page;
  });
  feed.refresh();
  feed.search("Nig"); feed.search("Night");
  assert.equal(feed.getSnapshot().page, undefined);
  await wait(360);
  late({ items: [], total: 0 });
  await wait(0);
  assert.equal(feed.getSnapshot().page, page);
  feed.search("cancel");
  feed.stop();
  await wait(320);
  assert.equal(calls, 2);
});

test("review is independent of advanced filters and resets incompatible states", async () => {
  const requests: string[] = [];
  const feed = new PaymentFeed(async body => {
    requests.push(body.state ?? "");
    assert.equal(body.from, "2026-12-01");
    assert.equal(body.until, "2026-12-03");
    return page;
  });
  const date = { period: "custom", from: "2026-12-01", to: "2026-12-02" };
  feed.apply({ ...date, state: "paid" });
  feed.showReview(true);
  feed.apply({ ...date, state: "processing" });
  feed.showReview(false);
  feed.apply({ period: "custom", from: "2026-12-13" });
  await wait(0);
  assert.deepEqual(requests, ["paid", "attention", "processing", ""]);
  assert.deepEqual(feed.getSnapshot().values, date);
  assert.equal(paymentFilters("ro", [], {}, false)[0]?.label, "Data plății");
  assert.equal(paymentFilters("en", [], {}, true)[0]?.label, "Last updated");
});

test("preview requests counts only, lost access removes rows, retry recovers", async () => {
  const feed = new PaymentFeed(async body => {
    if (!body.countOnly) return page;
    if (body.state === "partial") throw { status: 403 };
    return { items: [], total: 41 };
  });
  feed.refresh();
  await wait(0);
  feed.previewCount({ state: "paid" });
  await wait(300);
  assert.equal(feed.count({ state: "paid" }), 41);
  assert.equal(feed.getSnapshot().page, page);
  feed.previewCount({ state: "partial" });
  await wait(300);
  assert.equal(feed.getSnapshot().error, true);
  assert.equal(feed.getSnapshot().page, undefined);
  feed.refresh();
  await wait(0);
  assert.equal(feed.getSnapshot().page, page);
});

test("invalid or unbounded responses fail closed", async () => {
  const feed = new PaymentFeed(async () => ({ items: Array(26).fill(row) }));
  feed.refresh();
  await wait(0);
  assert.equal(feed.getSnapshot().error, true);
  assert.equal(feed.getSnapshot().page, undefined);
});

test("currency, short order reference, time zone and partial refunds", () => {
  const fields = paymentFields(row, "ro");
  assert.equal(fields.amount, "12,05 RON");
  assert.equal(fields.shortId, "E0D5B561");
  assert.match(paymentDate(row.purchasedAt, "en"), /1 Dec 2026.*00:00/);
  const partial = paymentFields({ ...row, refundedAmountBani: 1000, status: "partial" }, "ro");
  assert.deepEqual(partial.facts.at(-1), ["Sumă rămasă", "2,05 RON"]);
  const unknown = paymentFields({ ...row, status: "refunded" }, "en");
  assert.deepEqual(unknown.facts.at(-1), ["Remaining amount", "Unconfirmed"]);
});
