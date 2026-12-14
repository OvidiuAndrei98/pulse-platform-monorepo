import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  filterInvitations, filterPromos, guestPage, invitationBatches, invitationResults, promoPhase, promoResults,
} from "../src/studio/guestLists";

const invitations = Array.from({ length: 19 }, (_, i) =>
  Array.from({ length: 100 }, (_, j) => ({
    id: i + "-" + j, batchId: "group-" + i, label: "Invitați " + i,
    batchIndex: 100 - j, ticketType: i % 2 ? "VIP" : undefined, validationHash: "fixture",
    status: j === 0 ? "used" as const : "active" as const,
  }))
).flat();

test("batch boundaries, ordering, and exports survive pagination", () => {
  const batches = invitationBatches(invitations);
  const first = guestPage(batches, 0);
  assert.equal(first.total, 19);
  assert.equal(first.items.length, 8);
  assert.equal(first.items[0].items.length, 100);
  assert.equal(guestPage(first.items[0].items, 1).items[0].batchIndex, 9);
  assert.equal(first.items[0].items.filter(row => row.status === "active").length, 99);
  assert.equal(invitations[0].batchIndex, 100);
  const last = guestPage(batches, 20);
  assert.deepEqual(last.items.map(row => row.id), ["group-16", "group-17", "group-18"]);
  assert.deepEqual([last.index, last.pages, last.start, last.end], [2, 3, 16, 19]);
  assert.equal(guestPage(first.items, 2).index, 0);
  assert.equal(guestPage([], 3).pages, 0);
});

test("search and status apply before grouping and paging, including legacy ticket types", () => {
  const filtered = filterInvitations(invitations, { status: "used" }, " invitati 18 ", "General");
  assert.deepEqual(filtered.map(ticket => ticket.id), ["18-0"]);
  assert.equal(filterInvitations(invitations, { tier: "VIP" }, "general", "General").length, 0);
  assert.equal(filterInvitations(invitations, {}, "general", "General").length, 1000);
  assert.equal(filterInvitations(invitations, { status: "revoked" }, "", "General").length, 0);
  const { metrics } = invitationResults(invitations, { tier: "General" }, "", "General");
  assert.deepEqual(metrics, [["mIssue", 1000], ["mUsed", 10], ["mActive", 990]]);
});

test("codes respect usage, limits, schedule boundaries and case-insensitive search", () => {
  const code = { id: "c", code: "BONUS", discountPercent: 10, redemptionsCount: 2,
    active: true, createdAt: "2026-01-01T10:00:00Z" };
  const time = Date.parse(code.createdAt);
  assert.equal(promoPhase({ ...code, startsAt: code.createdAt }, time - 1), "mPending");
  assert.equal(promoPhase({ ...code, startsAt: code.createdAt }, time), "mActive");
  assert.equal(promoPhase({ ...code, endsAt: code.createdAt }, time), "mClosed");
  const closed = { ...code, id: "d", maxRedemptions: 2 };
  assert.deepEqual(filterPromos([code, closed], { status: "mClosed", usage: "mUsed" }, "bon"), [closed]);
  assert.deepEqual(filterPromos([code, closed], { usage: "mUnused" }, ""), []);
  assert.deepEqual(promoResults([code, closed], {}, "").metrics, [["mCodes", 2], ["mActive", 1], ["mUses", 4]]);
});
