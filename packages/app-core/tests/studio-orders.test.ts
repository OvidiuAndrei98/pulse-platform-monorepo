import { strict as assert } from "node:assert";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { exportOrders, orderFields, orderFilters, orderRange, orderStock } from "../src/studio/eventOrders";
import { PaymentFeed, type StudioPayment } from "../src/studio/payments";
import type { StudioOperations } from "../src/studio/operations";

const event = {
  id: "edition",
  title: "Night",
  ticketTypes: [
    { id: "a", name: "General", priceRon: 80, capacity: 10, ticketsSold: 0 },
    { id: "b", name: "VIP", priceRon: 100, capacity: 5, ticketsSold: 1 },
  ],
};
const item: StudioPayment = {
  orderId: "e0d5b561-0000-4000-8000-000000000001",
  eventTitle: "Night",
  eventId: event.id,
  buyerName: "Ana Pop",
  ticketCount: 3,
  purchasedAt: "2026-12-14T20:48:00Z",
  updatedAt: "2026-12-14T20:48:00Z",
  platformFeeBani: 800,
  customerTotalBani: 15800,
  ticketValueBani: 15000,
  refundedAmountBani: 0,
  stripeRefundStatus: "none",
  status: "paid",
  lines: [
    { ticketTypeId: "a", name: "General", quantity: 2, unitPriceRon: 50, validations: [false, true] },
    { ticketTypeId: "b", name: "VIP", quantity: 1, unitPriceRon: 80, validations: [false] },
  ],
};

test("mixed orders use historical unit prices and discounted value, without adding fees", () => {
  const view = orderFields(item, "ro");
  assert.equal(view.kind, "2 × General · 1 × VIP");
  assert.equal(view.discount, "30 lei");
  assert.equal(view.value, "150 lei");
  assert.equal(view.checked, "1 / 3");
  assert.equal(view.action, undefined);
  assert.equal(view.initials, "AP");
  const empty = orderFields({ ...item, lines: undefined, ticketValueBani: undefined }, "en");
  assert.equal(empty.checked, "—");
  assert.equal(empty.value, "—");
  assert.equal(empty.action, undefined);
});

test("refund controls distinguish paid, booked, reversed and review orders", () => {
  const unused = { ...item, ticketCount: 1, lines: item.lines!.slice(1) };
  assert.equal(orderFields(unused, "ro").action, "start");
  const free = orderFields({ ...unused, customerTotalBani: 0, ticketValueBani: 0 }, "ro");
  assert.equal(free.action, undefined);
  assert.equal(free.status, "Rezervată");
  const reversed = orderFields(
    { ...unused, status: "refunded", stripeRefundStatus: "succeeded", refundedAmountBani: 15800 },
    "ro",
  );
  assert.equal(reversed.action, "details");
  assert.equal(reversed.refunded, "158 lei");
  assert.equal(reversed.checked, "—");
  assert.equal(orderFields({ ...unused, status: "review", operationStatus: "requested" }, "en").action, "approve");
});

test("event stats override stale card counts, exclude invitations and never use other events", () => {
  const data = {
    eventId: event.id,
    totalRevenueBani: 25000,
    scans: { invitations: { issued: 3, used: 1 }, byType: [{ ticketTypeId: "a", sold: 10, validated: 9 }] },
  } as StudioOperations;
  const stock = orderStock(event, data, "ro");
  assert.deepEqual(
    stock.summary.map((m) => m.value),
    ["10", "5", "250"],
  );
  assert.equal(stock.types[0]?.stock, "Epuizat");
  assert.equal(stock.types[1]?.sold, 0);
  assert.equal(orderStock(event, { ...data, eventId: "other" }, "en").summary[2]?.value, "—");
  assert.equal(orderRange(1, 7, 9, "ro"), "8–9 din 9 comenzi");
  assert.equal(orderRange(0, 7, 1, "ro"), "1 comandă");
  assert.equal(orderRange(0, 7, 20, "ro"), "1–7 din 20 de comenzi");
  assert.equal(orderRange(0, 7, 1, "en"), "1 order");
  assert.deepEqual(
    orderFilters("en", event).map((g) => g.key),
    ["ticketTypeId", "state", "access"],
  );
});

test("order mode scopes every page, preserves overall count and resets filters when entering from a type", async () => {
  const feed = new PaymentFeed(
    async (body) => {
      assert.equal(body.limit, 7);
      assert.equal(body.eventId, event.id);
      assert.equal(body.orderView, true);
      return { items: [item], total: body.ticketTypeId ? 2 : 23 };
    },
    event.id,
    true,
  );
  feed.refresh();
  await wait(0);
  feed.apply({ ticketTypeId: "a", access: "partial", state: "paid", eventId: "other" });
  await wait(0);
  assert.equal(feed.currentQuery().access, "partial");
  feed.search("Ana");
  feed.filterOrders("b");
  await wait(0);
  assert.equal(feed.currentQuery().query, undefined);
  assert.equal(feed.currentQuery().access, undefined);
  assert.equal(feed.currentQuery().ticketTypeId, "b");
  assert.equal(feed.getSnapshot().orderTotal, 23);
  assert.equal(feed.getSnapshot().total, 2);
  feed.stop();
});

test("CSV follows cursor and filters, neutralizes formulas, excludes unrelated fields and fails closed on mixed events", async () => {
  const scope = { orderView: true, eventId: event.id, ticketTypeId: "a" };
  const signal = new AbortController().signal;
  const csv = await exportOrders(
    async (q) => {
      assert.equal(q.ticketTypeId, "a");
      return q.cursor
        ? { items: [{ ...item, orderId: "another" }] }
        : { items: [{ ...item, buyerName: '\t=1+"2"', buyerEmail: "PRIVATE" }], nextCursor: "b" };
    },
    scope,
    "ro",
    signal,
  );
  assert.equal(csv.split("\r\n").length, 3);
  assert.ok(csv.includes(`"'=1+""2"""`));
  assert.ok(!csv.includes("PRIVATE"));
  await assert.rejects(exportOrders(async () => ({ items: [{ ...item, eventId: "other" }] }), scope, "ro", signal));
  await assert.rejects(exportOrders(async () => ({ items: [item], nextCursor: "repeat" }), scope, "ro", signal));
});
