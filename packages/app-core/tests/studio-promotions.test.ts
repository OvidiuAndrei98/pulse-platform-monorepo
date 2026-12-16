import test from "node:test";
import assert from "node:assert/strict";
import { campaignPeriod, campaignReceipt } from "../src/dashboard/financialStudio";
import { promotionDates } from "../src/promotions/promotionDates";
import { promotionEventChoices, samePromotionOffer, studioCampaignDays, studioCampaigns, studioPromotionEligibility } from "../src/studio/promotions";

const one = { id: "one_day", days: 1, name: "One", amountRon: 32, placement: "home_banner", description: "", reservationSeconds: 240 } as const;
const spring = { startsAt: "2026-03-28T22:00:00Z", endsAt: "2026-03-29T21:00:00Z" };
const autumn = { startsAt: "2026-10-24T21:00:00Z", endsAt: "2026-10-25T22:00:00Z" };

test("promotion picker shows eligible events in date order and searches Romanian venues and cities", () => {
  const now = Date.parse("2026-12-14T19:00:00Z");
  const event = { id: "later", status: "published", startTime: "2026-12-19T20:00:00Z",
    endTime: "2026-12-20T01:00:00Z", title: "Nocturnă", city: "București", locationName: "Piața Unirii" };
  const events = [event, { ...event, id: "now", title: "Live", startTime: "2026-12-14T18:00:00Z" },
    { ...event, id: "draft", status: "draft" }, { ...event, id: "ended", endTime: autumn.endsAt }];
  const choices = (query: string) => promotionEventChoices(events, [one], now, query, "ro");
  assert.deepEqual(choices("bucuresti").map(row => row.id), ["now", "later"]);
  assert.equal(choices("piata unirii")[0]?.live, true);
  assert.equal(choices("nocturna")[0]?.schedule, "19 dec · 22:00");
  assert.equal(choices("absent").length, 0);
  assert.equal(events[0]?.id, "later");
});

test("compact campaign periods keep both calendar years and exclude the ending midnight", () => {
  const period = { startsAt: "2026-12-14T22:00:00Z", endsAt: "2026-12-16T22:00:00Z" };
  for (const language of ["en", "ro"]) {
    const compact = campaignPeriod(period, language, "compact");
    assert.match(compact, /15.*16/);
    assert.doesNotMatch(compact, /17/);
    assert.equal(compact.match(/2026/g)?.length, 1);
    assert.equal(campaignPeriod(period, language).match(/2026/g)?.length, 2);
    assert.match(campaignPeriod({ ...period, endsAt: "2027-01-02T22:00:00Z" }, language, "compact"), /2026.*2027/);
    assert.equal(campaignPeriod(spring, language, "compact"), campaignPeriod(spring, language));
  }
});

test("local midnight determines eligibility and day bars even on 23 and 25 hour days", () => {
  for (const window of [spring, autumn]) {
    const now = Date.parse(window.startsAt);
    const edition = { status: "published", endTime: window.endsAt };
    const [day] = promotionDates(one, window.endsAt, new Date(now));
    assert.ok(day);
    assert.equal(studioPromotionEligibility(edition, [one], now), null);
    assert.equal(studioPromotionEligibility({ ...edition, endTime: new Date(Date.parse(window.endsAt) - 1).toISOString() }, [one], now), "tooShort");
    assert.deepEqual(studioCampaignDays(window, now), [{ date: day, state: "current" }]);
    assert.equal(studioCampaignDays(window, Date.parse(window.endsAt))[0]?.state, "elapsed");
    assert.ok(!campaignPeriod(window, "en").includes("–"));
    assert.equal(studioPromotionEligibility(edition, [one], Date.parse(window.endsAt)), "ended");
  }
});

test("an absent or unpublished edition stays ineligible and Thursday plans use the next local Thursday", () => {
  const now = Date.parse("2026-12-30T16:00:00Z");
  const event = { status: "published", endTime: "2027-01-02T22:00:00Z" };
  const weekend = { id: "thu_sat", days: 3 } as const;
  assert.equal(studioPromotionEligibility(undefined, [one], now), "missing");
  assert.equal(studioPromotionEligibility({ ...event, status: "draft" }, [one], now), "unpublished");
  assert.equal(studioPromotionEligibility(event, [], now), "catalog");
  assert.equal(studioPromotionEligibility(event, [weekend], now), null);
  assert.deepEqual(promotionDates(weekend, event.endTime, new Date(now)), ["2026-12-31"]);
  assert.deepEqual(studioCampaignDays({ startsAt: "2026-12-30T22:00:00Z", endsAt: event.endTime }, now).map(d => d.date),
    ["2026-12-31", "2027-01-01", "2027-01-02"]);
});

test("a fresh catalog must still match the selected placement, price, interval and reservation", () => {
  assert.equal(samePromotionOffer(one, [one]), true);
  for (const changes of [{ placement: "feed" as const }, { amountRon: 41 }, { days: 2 }, { reservationSeconds: 120 }]) {
    assert.equal(samePromotionOffer(one, [{ ...one, ...changes }]), false);
  }
  assert.equal(samePromotionOffer(one, null), false);
});

test("campaign results use matching rows, authoritative statuses and weighted CTR", () => {
  const now = Date.parse(spring.startsAt);
  const base = { ...spring, status: "active", eventId: "a", eventTitle: "Seară", impressionsCount: 12, clicksCount: 4 } as const;
  const upcoming = { ...base, ...autumn, status: "scheduled", impressionsCount: 0, clicksCount: 0 } as const;
  const rows = [base, { ...base, impressionsCount: 714, clicksCount: 113 }, upcoming, { ...base, eventId: "b" }];
  const result = studioCampaigns(rows, { eventId: "a", search: "SEARA", now });
  assert.equal(result.ctr?.toFixed(2), "16.12");
  assert.equal(result.active.length, 2);
  assert.equal(result.next, upcoming);
  assert.equal(result.counts.all, 3);
  const scheduled = studioCampaigns(rows, { status: "scheduled", now });
  assert.equal(scheduled.counts.active, 3);
  assert.equal(scheduled.rows.length, 1);
  assert.equal(scheduled.active.length, 0);
  assert.equal(scheduled.ctr, null);
  assert.equal(studioCampaigns(rows, { eventId: "b", now }).ctr?.toFixed(2), "33.33");
  assert.equal(studioCampaigns(rows, { search: "unknown", now }).rows.length, 0);
});

const finished = {
  ...spring, id: "campaign", eventId: "event", eventTitle: "Night shift", plan: "full_week",
  placement: "home_banner", status: "completed", createdAt: spring.startsAt, amountRon: 200,
  impressionsCount: 176, clicksCount: 10, ctr: .0568, attentionRequired: false,
} as const;

test("receipt keeps a single campaign's numbers and local date, independent of aggregate filters", () => {
  const view = campaignReceipt(finished, "en-GB", key => key, "200 RON");
  assert.deepEqual(view.metrics.map(item => item.value), ["176", "10", "5.68%"]);
  assert.deepEqual(view.offer.map(row => row[1]), ["promotions.bannerName", "promotions.plans.full_week.name", campaignPeriod(spring, "en-GB")]);
  assert.deepEqual(view.billing.map(row => row[1]), ["200 RON", "Confirmed", "Not issued"]);
  assert.deepEqual(view.compact, [...view.offer.slice(0, 2), ...view.billing]);
});

test("pending campaigns show no results and a partial refund stays distinct from a missing invoice", () => {
  const wait = campaignReceipt({ ...finished, status: "pending_payment" }, "ro-RO", key => key, "200 RON");
  assert.equal(wait.pending, "promotions.paymentAwaiting");
  assert.deepEqual(wait.metrics, []);
  assert.equal(wait.billing[1]?.[1], "În așteptare");
  const refund = campaignReceipt({
    ...finished, status: "cancelled", invoiceRefundStatus: "partial", invoiceStatus: "issued",
  }, "ro-RO", key => key, "200 RON");
  assert.equal(refund.billing[1]?.[1], "Rambursată parțial");
  assert.equal(refund.billing[2]?.[1], "promotions.invoiceStatus.issued");
});
