import assert from "node:assert/strict";
import test from "node:test";
import { mixFeedPromotions, nextPromotionExpiry, promotionIsCurrent } from "@packages/app-core/events/promotions";

test("cached promotions stop at the campaign or event end, whichever comes first", () => {
  const now = Date.parse("2026-11-17T14:00:00Z");
  const active = { endsAt: "2026-11-18T00:00:00Z", event: { endTime: "2026-11-18T03:00:00Z" } };
  assert.equal(promotionIsCurrent(active, now), true);
  assert.equal(promotionIsCurrent({ ...active, endsAt: new Date(now).toISOString() }, now), false);
  assert.equal(promotionIsCurrent({ ...active, event: { endTime: new Date(now).toISOString() } }, now), false);
  assert.equal(promotionIsCurrent({ event: active.event }, now), true);
});

test("standard promotion inserts only matching events and preserves the remaining organic order", () => {
  const events = [{ id: "first", live: true }, { id: "second", live: true }, { id: "third", live: true }];
  const mixed = mixFeedPromotions(events, [
    { placement: "feed", campaignId: "live-campaign", event: { id: "second", live: true } },
    { placement: "feed", campaignId: "future-campaign", event: { id: "future", live: false } },
    { placement: "home_banner", campaignId: "banner-campaign", event: { id: "banner", live: true } },
  ], "spottr-home-live", (event) => event.live);
  assert.equal(mixed.filter((event) => event.id === "second").length, 1);
  assert.deepEqual(mixed.filter((event) => event.id !== "second").map((event) => event.id), ["first", "third"]);
});

test("the promotion clock ignores previous deadlines and stops at the next expiry", () => {
  const now = Date.parse("2026-11-17T14:00:00Z");
  const campaigns = [
    { endsAt: "2026-11-17T13:00:00Z", event: { endTime: "2026-11-18T01:00:00Z" } },
    { endsAt: "2026-11-18T00:00:00Z", event: { endTime: "2026-11-17T18:00:00Z" } },
    { endsAt: "2026-11-17T20:00:00Z", event: { endTime: "2026-11-18T01:00:00Z" } },
  ];
  assert.equal(nextPromotionExpiry(campaigns, now), Date.parse("2026-11-17T18:00:00Z"));
  assert.equal(nextPromotionExpiry(campaigns, Date.parse("2026-11-17T20:00:00Z")), undefined);
});
