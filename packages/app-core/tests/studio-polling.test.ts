import assert from "node:assert/strict";
import test from "node:test";
import { campaignInterval, invoicesPending, overviewInterval, wardrobeInterval } from "../src/dashboard/polling";
import { WardrobeStore, type Request } from "../src/wardrobe/model";

test("Studio slows inactive lists but not admission, custody or pending billing", () => {
  const now = Date.parse("2035-02-01T22:00:00Z");
  const event = { status: "published", startTime: "2035-02-01T21:00:00Z", endTime: "2035-02-02T03:00:00Z" };
  assert.equal(overviewInterval([event], now), 15_000);
  assert.equal(overviewInterval([event], now - 7_200_000), 15_000);
  assert.equal(overviewInterval([event], now - 8_000_000), 60_000);
  assert.equal(overviewInterval([{ ...event, status: "cancelled" }], now), 60_000);
  assert.equal(overviewInterval([event], Date.parse(event.endTime)), 60_000);
  assert.equal(campaignInterval([{status:"pending_payment"}]), 15_000);
  assert.equal(campaignInterval([]), 60_000);
  assert.ok(invoicesPending([{status:"issued", refundStatus:"processing"}]));
  assert.ok(invoicesPending([{status:"dispatching"}]));
  assert.ok(!invoicesPending([{status:"issued"}]));
  assert.equal(wardrobeInterval(true, "", 5000), 15_000);
  assert.equal(wardrobeInterval(true, "active", 5000), 5000);
  assert.equal(wardrobeInterval(false, "", 5000), 5000);
});

test("desk ticks skip the catalog, keep custody current and invalidate on revocation", async () => {
  const paths: string[] = [];
  let forbidden = false;
  const store = new WardrobeStore((async (path) => {
    paths.push(path);
    if (path === "/wardrobe/events") return [{id:"show", canManage:true}];
    if (forbidden) throw Object.assign(new Error("WARDROBE_ACCESS_DENIED"), {status:403});
    return {eventId:"show", deposits:[], zones:[], staff:[], audit:[], nextCursor:""};
  }) as Request, {personal:false, autoSelectFirst:false});
  await store.change({eventId:"show"});
  paths.length = 0;
  for (let i=0; i<12; i++) await store.refresh(true, {background:true});
  assert.equal(paths.length,12);
  assert.ok(paths.every(path => path.startsWith("/wardrobe/events/show?") && path.includes("includeAudit=false")));
  await store.change({history:true});
  assert.equal(paths.at(-1)?.includes("includeAudit=false"), false);
  forbidden = true;
  await store.refresh(true, {background:true});
  assert.equal(store.snapshot().overview, undefined);
  assert.equal(store.snapshot().eventId,"");
  await store.refresh(true, {background:true});
  assert.equal(paths.at(-1), "/wardrobe/events");
  store.dispose();
});
