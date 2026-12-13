import test from "node:test";
import assert from "node:assert/strict";
import { WardrobeStore, type Request, type Deposit, type Zone, type Overview } from "../src/wardrobe/model";
import { cloakroomMap, matchStored, matchEntries, scanTime, type EntryRow } from "../src/studio/desktopOperations";

const zone: Zone = {
  id: "zone", name: "Main", prefix: "A", kind: "any",
  capacity: 22, enabled: true, revision: 1, occupied: 2,
};
const deposits = [
  {eventId:"1",zoneId:"zone",number:"A001",status:"stored",customerName:"Ștefan"},
  {eventId:"1",zoneId:"zone",number:"A002",status:"reserved"},
  {eventId:"1",zoneId:"zone",number:"A003",status:"returned"},
  {eventId:"2",zoneId:"zone",number:"A004",status:"stored"},
  {eventId:"1",zoneId:"other",number:"A005",status:"stored"},
] as Deposit[];
const overview = {eventId:"1", deposits} as Overview;

test("The rack includes reservations in occupancy but only stored items in lookup", () => {
  const places = cloakroomMap(overview,zone);
  assert.equal(places?.length, 22);
  assert.equal(places?.[1].deposit?.status,"reserved");
  assert.equal(places?.[2].deposit,undefined);
  assert.equal(places?.[21].number,"A022");
  assert.deepEqual(matchStored(overview, zone, ""),[deposits[0]]);
  assert.deepEqual(matchStored(overview, zone, "stefan"),[deposits[0]]);
  assert.deepEqual(matchStored(overview, zone, "a002"),[]);
});

test("Never infer individual free places from a partial, inconsistent or oversized rack", () => {
  assert.equal(cloakroomMap({...overview, deposits:deposits.slice(0,1)},zone), undefined);
  assert.equal(cloakroomMap({...overview,deposits:[deposits[0]!,deposits[0]!]},zone),undefined);
  assert.equal(cloakroomMap(overview,{...zone,prefix:"B"}), undefined);
  assert.equal(cloakroomMap(overview,{...zone,capacity:500}), undefined);
});

test("Admissions use the event clock, with case and accent insensitive operator, type and ID lookup", () => {
  const entries = [{ticketId:"ABCD",ticketType:"VIP",scannedBy:{name:"Mădălin"}}] as EntryRow[];
  for (const token of ["abcd","Vip","madalin"]) assert.deepEqual(matchEntries(entries,token),entries);
  assert.deepEqual(matchEntries(entries,"other"),[]);
  assert.equal(scanTime("2026-07-14T20:01:00Z"),"23:01");
  assert.equal(scanTime("2026-12-14T20:01:00Z"),"22:01");
});

test("A missing event is definitive only after an authorized catalog response. Denial clears the previous result", async () => {
  let denied = false;
  const store = new WardrobeStore((async () => {
    if (denied) throw { status: 403 };
    return [];
  }) as Request, {personal:false});
  assert.ok(!store.snapshot().catalogLoaded);
  const pending = store.refresh(true);
  assert.ok(!store.snapshot().catalogLoaded);
  await pending;
  assert.equal(store.snapshot().catalogLoaded, true);
  denied = true;
  await store.refresh(true);
  assert.equal(store.snapshot().catalogLoaded, false);
  assert.deepEqual(store.snapshot().error, {status:403});
  denied = false;
  await store.refresh(true);
  assert.equal(store.snapshot().error, null);
  assert.equal(store.snapshot().catalogLoaded, true);
});

test("An old denial cannot clear the desk selected while the first event is still loading", async () => {
  let rejectOld!: (reason: unknown) => void;
  const first = new Promise<never>((_, reject) => { rejectOld = reject; });
  const store = new WardrobeStore((async (path: string) => {
    if (path === "/wardrobe/events") return [{id:"1"}, {id:"2"}];
    if (path.startsWith("/wardrobe/events/1?")) return first;
    return { ...overview, eventId: "2" };
  }) as Request, {personal:false, autoSelectFirst:false});
  await store.refresh(true);
  const old = store.change({ eventId: "1" });
  await Promise.resolve();
  await store.change({ eventId: "2" });
  rejectOld({status:403});
  await old;
  assert.equal(store.snapshot().eventId,"2");
  assert.equal(store.snapshot().overview?.eventId,"2");
  assert.equal(store.snapshot().catalogLoaded,true);
  assert.equal(store.snapshot().error,null);
});
