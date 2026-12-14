import { strict as assert } from "node:assert";
import test from "node:test";
import {
  DocumentFeed, documentFilters, documentQuery, filterFinance, filterPurchases, financeFilters, invoiceCollection,
  purchaseFilters, reviewState, studioPeriod,
} from "../src/studio/documents";
import { studioRevenue, type StudioDocument, type StudioDocumentPage, type StudioDocumentQuery } from "../src/studio/finance";
import { changeStudioFilter, studioFilterSelection } from "../src/studio/filters";
import { invoiceConnection, invoiceDraft, invoiceSelection, invoiceSelectionIssue } from "../src/dashboard/financialStudio";

test("invoice links only select an existing collection", () => {
  for (const kind of ["buyer", "commission", "promotion"]) assert.equal(invoiceCollection(kind), kind);
  for (const value of [null, "", "other", "buyer&state=issued"]) assert.equal(invoiceCollection(value), undefined);
});

const row: StudioDocument = {
  id: "c1", collection: "buyer", status: "issued", kind: "credit_note", provider: "oblio", amountBani: -8000,
  series: "SP", number: "0042", createdAt: "2026-03-29T17:00:00Z", canRetry: false,
};
const page: StudioDocumentPage = { items: [row], total: 1, unfilteredTotal: 3, providers: ["oblio", "smartbill"] };
const values = { state: "issued", kind: "credit_note" };
const wait = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

test("personal tickets never open another order for the same event, even after a transfer", () => {
  const event = { eventId: "id1", eventTitle: "Școală", startTime: "2026-03-28T22:00:00Z" };
  const order = { ...event, id: "0027", status: "completed", paidTotalBani: 7200, refundedAmountBani: 0 };
  const ticket = { ...event, id: "ticket", orderId: order.id, ticketTypeName: "Standard" };
  const transferred = { ...ticket, id: "received", orderId: "another" };
  const wrongEdition = { ...ticket, id: "other", eventId: "id2" };
  const matched = filterPurchases([ticket], [order], "0027", { state: "paid", period: "upcoming" }, "2026-03-29");
  assert.equal(matched.featuredOrder, order);
  assert.equal(matched.count, 1);
  assert.equal(filterPurchases([transferred], [order], "", {}).featuredOrder, undefined);
  assert.equal(filterPurchases([wrongEdition], [order], "", {}).featuredOrder, undefined);
  assert.deepEqual(filterPurchases([transferred, ticket, wrongEdition], [order], "scoala", { state: "paid" }).tickets, [ticket]);
  assert.equal(filterPurchases([ticket], [order], "", { period: "past" }, "2026-03-29").count, 0);
  assert.equal(filterPurchases([ticket], [order], "", { period: "past" }, "2026-03-30").count, 1);
});

test("personal filters hide abandoned sessions and reflect actual refunds, failed attempts and free purchases", () => {
  const order = { eventId: "event", eventTitle: "Open", startTime: "2026-03-28T22:00:00Z",
    id: "0027", status: "completed", paidTotalBani: 7200, refundedAmountBani: 0 };
  const partial = { ...order, refundedAmountBani: 100 };
  const free = { ...order, id: "0028", paidTotalBani: 0 };
  const abandoned = { ...order, id: "0029", status: "pending" };
  const failed = { ...order, id: "0030", status: "failed", paymentAttemptedAt: "2026-03-27T18:00:00Z" };
  const orders = [partial, free, abandoned, failed];
  assert.deepEqual(filterPurchases([], orders, "", {}).orders, [partial, free, failed]);
  assert.deepEqual(filterPurchases([], orders, "", { state: "refunded" }).orders, [partial]);
  assert.deepEqual(filterPurchases([], orders, "", { state: "paid" }).orders, []);
  assert.deepEqual(purchaseFilters("en", orders, {})[0]?.options.map(item => item.value), ["", "refunded", "free", "failed"]);
});

test("invoicing provider connections never populate secrets or reuse credentials from a different account", () => {
  const company = { isVerified: true, verificationStatus: "approved", cui: "0123456" } as const;
  const saved = { provider: "oblio", connected: true, credentialsConfigured: true, enabled: true, accountEmail: "billing@example.test",
    companyVatCode: "RO 0123456", sendEmail: true, sendToSpv: true, seriesName: "SP", vatName: "Standard", vatPercentage: 21,
    apiToken: "omitted" } as const;
  const draft = invoiceDraft("oblio", saved, company);
  assert.equal(draft.apiToken, "");
  const connection = invoiceConnection(draft, saved, company);
  assert.ok(connection.ready);
  assert.equal(connection.options.apiToken, undefined);
  assert.equal(connection.options.companyVatCode, "RO0123456");
  assert.equal(invoiceConnection({ ...draft, accountEmail: "new@example.test" }, saved, company).ready, false);
  assert.equal(invoiceConnection({ ...draft, companyVatCode: "RO123456", apiToken: "new" }, saved, company).ready, false);
  assert.equal(invoiceConnection(draft, saved, { ...company, isVerified: false }).ready, false);
  const other = invoiceDraft("smartbill", saved, company);
  assert.equal(invoiceConnection(other, saved, company).ready, false);
  assert.equal(invoiceConnection({ ...other, apiToken: "new", sendToSpv: true }, saved, company).payload.sendToSpv, false);
  const options = { series: [{ name: "SS", default: true }], vatRates: [{ name: "", percentage: 0, default: true }] };
  assert.equal(invoiceSelectionIssue(options, invoiceSelection(options, draft)), "invoiceOptionsChanged");
  assert.equal(invoiceSelectionIssue(options, invoiceSelection(options, other)), null);
});

test("revenue uses the complete matching editions and never assumes an unknown payout", () => {
  const paid = { grossCollectedBani: 530500, refundedBani: 0, platformFeeBani: 34700, refundsNeedingAttention: 0 };
  assert.deepEqual(studioRevenue([paid]), {
    grossCollectedBani: 530500, platformFeeBani: 34700, beforeProcessorBani: 495800, refundedBani: 0,
    ticketValueBani:null, returnedFeeBani:null, processorFeeBani: null, estimatedPayoutBani: null,
  });
  assert.equal(studioRevenue([{ ...paid, refundedBani: 511 }]).beforeProcessorBani, 495289);
  assert.equal(studioRevenue([{ ...paid, refundsNeedingAttention: 1 }]).beforeProcessorBani, null);
  assert.equal(studioRevenue([{ ...paid, grossCollectedBani: undefined }]).beforeProcessorBani, null);
});

test("finance uses Bucharest inclusive dates, duplicate titles and immutable event scope", () => {
  const events = [
    { eventId: "a", eventTitle: "Școală", startTime: "2026-03-28T22:00:00Z" },
    { eventId: "b", eventTitle: "Școală", startTime: "2026-03-29T20:59:59Z" },
    { eventId: "c", eventTitle: "Școală", startTime: "2026-03-29T21:00:00Z" },
  ];
  const dates = { period: "custom", from: "2026-03-29", to: "2026-03-29" };
  assert.deepEqual(filterFinance(events, " SCOALA ", dates), events.slice(0, 2));
  assert.deepEqual(filterFinance(events, "", { ...dates, eventId: "b" }, "a"), []);
  const options = financeFilters("en", events, false, dates)[1]!.options;
  assert.notEqual(options[1]?.label, options[2]?.label);
  assert.ok(financeFilters("en", events, false, dates, true).every(group => group.key !== "eventId"));
});

test("refund searches are limited to order and event details, using the last updated date", () => {
  const first = { eventId: "a", eventTitle: "Open", updatedAt: "2026-01-03T11:00:00Z", orderId: "0027",
    operationStatus: "pending", buyerEmail: "private@example.test" };
  const second = { ...first, orderId: "0028", operationStatus: "failed" };
  assert.equal(reviewState(first), "processing");
  assert.deepEqual(filterFinance([first, second], "0028", { state: "review", period: "month" }, undefined, "2026-01-07"), [second]);
  assert.deepEqual(filterFinance([first], "private", {}), []);
  assert.deepEqual(filterFinance([first], "", { state: "review" }), []);
});

test("filter groups preserve leading zeros, historical providers and independent chips", () => {
  const groups = documentFilters("en", "buyer", page.providers, values, "2027-01-03");
  assert.equal(groups[0]?.options[2]?.label, "December 2026");
  assert.equal(studioFilterSelection(groups, values).length, 2);
  assert.deepEqual(documentQuery("buyer", "  SP  0042 ", values), { ...values, collection: "buyer", query: "SP 0042" });
  assert.deepEqual(changeStudioFilter(values, "kind", ""), { state: "issued" });
  assert.equal(groups[3]?.options[2]?.label, "SmartBill");
});

test("calendar dates use inclusive selections, exclusive end and reject incomplete ranges", () => {
  const custom = { period: "custom", from: "2026-03-29", to: "2026-03-30" };
  assert.deepEqual(studioPeriod(custom), { from: "2026-03-29", until: "2026-03-31" });
  assert.equal(studioPeriod({ ...custom, to: "" }), null);
  assert.deepEqual(changeStudioFilter(custom, "period", ""), {});
  assert.deepEqual(studioPeriod({ period: "previous" }, "2027-01-03"), { from: "2026-12-01", until: "2027-01-01" });
  assert.deepEqual(studioPeriod({ period: "month" }, "2028-02-29"), { from: "2028-02-01", until: "2028-03-01" });
});

test("count-only pending+credit has no effect on applied pages, retry and revocation clear private data", async () => {
  const calls: StudioDocumentQuery[] = [];
  let deny = false;
  const list = new DocumentFeed("buyer", async body => {
    calls.push(body);
    if (deny) throw { status: 403 };
    if (body.countOnly) return { ...page, items: [], total: body.state === "pending" ? 0 : 1 };
    if (body.cursor) return { ...page, items: [row, { ...row, id: "c2" }], total: 2 };
    return { ...page, nextCursor: "next", total: 2 };
  });
  list.search("S"); list.search("SP0042");
  await wait(300);
  assert.equal(calls.length, 1);
  list.remember();
  list.more();
  await wait();
  assert.equal(calls[1]?.cursor, "next");
  const pending = { ...values, state: "pending" };
  list.previewCount(values); list.previewCount(pending);
  assert.equal(list.count(pending), "loading");
  await wait(300);
  assert.equal(list.count(pending), 0);
  assert.equal(list.getSnapshot().page?.items.length, 2);
  assert.deepEqual(list.getSnapshot().values, {});
  list.apply(values);
  await wait();
  assert.equal(calls.at(-1)?.cursor, undefined);
  assert.equal(calls.at(-1)?.query, "SP0042");
  assert.deepEqual(list.getSnapshot().recent, ["SP0042"]);
  deny = true;
  list.refresh();
  await wait();
  assert.equal(list.getSnapshot().page, undefined);
  assert.deepEqual(list.getSnapshot().recent, []);
  list.stop();
});

test("stale asynchronous responses cannot overwrite a later search", async () => {
  let resolve!: (p: StudioDocumentPage) => void;
  const feed = new DocumentFeed("buyer", body => body.query ? Promise.resolve(page) : new Promise(done => { resolve = done; }));
  feed.refresh();
  feed.search("sp 0042");
  await wait(300);
  resolve({ ...page, items: [], total: 0 });
  await wait();
  assert.equal(feed.getSnapshot().page?.total, 1);
  feed.stop();
});

test("revoked access during a preview cancels outstanding page requests and clears the search", async () => {
  let resolve!: (p: StudioDocumentPage) => void;
  let deny = false;
  const feed = new DocumentFeed("buyer", async body => {
    if (body.countOnly) throw { status: 403 };
    if (deny) return new Promise(done => { resolve = done; });
    return page;
  });
  feed.search("SP0042");
  feed.refresh();
  await wait();
  feed.remember();
  deny = true;
  feed.refresh();
  feed.previewCount(values);
  await wait(300);
  resolve(page);
  await wait();
  assert.equal(feed.count(values), "error");
  assert.deepEqual(feed.getSnapshot().recent, []);
  assert.equal(feed.getSnapshot().query, "");
  assert.equal(feed.getSnapshot().page, undefined);
  feed.stop();
});

test("returning from a document on page five restores all loaded rows within server limits", async () => {
  const rows = Array.from({ length: 141 }, (_, index) => ({ ...row, id: String(index) }));
  const feed = new DocumentFeed("buyer", async ({ cursor, limit = 25 }) => {
    assert.ok(limit <= 100);
    const start = Number(cursor ?? "0");
    const items = rows.slice(start, start + limit);
    return { ...page, items, nextCursor: start + limit < rows.length ? String(start + limit) : undefined };
  });
  feed.refresh();
  await wait();
  for (let i = 0; i < 4; i++) { feed.more(); await wait(); }
  assert.equal(feed.getSnapshot().page?.items.length, 125);
  feed.refresh();
  await wait();
  assert.equal(feed.getSnapshot().page?.items.at(-1)?.id, "124");
  feed.more();
  await wait();
  assert.equal(feed.getSnapshot().page?.items.length, 141);
  feed.stop();
});
