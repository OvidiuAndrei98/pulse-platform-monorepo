import { strict as assert } from "node:assert";
import test from "node:test";
import { accessHours, accessPicker, resolveAccess } from "../src/events/accessSchedule";
import { validGrantHours } from "../src/studio/gateAccess";

const afterDark = {startTime:"2027-12-11T21:00:00Z",endTime:"2027-12-12T03:00:00Z"};
const draft = {startTime:"2027-12-11T23:00",endTime:"2027-12-12T05:00"};
const planned = {...afterDark,accessStartsAt:"2027-12-11T20:00:00Z",accessEndsAt:"2027-12-12T01:00:00Z"};

test("new events follow showtime, legacy omissions and early gates survive editing",()=>{
  assert.deepEqual(resolveAccess(draft,afterDark).limits,{accessStartsAt:afterDark.startTime,accessEndsAt:afterDark.endTime});
  assert.deepEqual(resolveAccess(draft,afterDark,afterDark).limits,{});
  assert.match(accessHours(planned,"en"),/11 Dec 22:00 – 12 Dec 03:00/);
  assert.equal(validGrantHours(planned,"2027-12-10T20:00:00Z",afterDark.endTime),true);
  assert.equal(validGrantHours(planned,"2027-12-10T19:59:59Z",afterDark.endTime),false);
  assert.equal(validGrantHours(afterDark,planned.accessStartsAt,afterDark.endTime),false);
});

test("spring gaps are invalid and either autumn instant can be selected explicitly",()=>{
  assert.equal(accessPicker("2026-03-29T03:30").skipped,true);
  const {choices} = accessPicker("2026-10-25T03:30");
  assert.deepEqual(choices.map(c=>c.label),["UTC+03:00","UTC+02:00"]);
  const fold = {...draft,accessStartsAt:"2026-10-25T03:30"};
  assert.ok(resolveAccess(fold,afterDark).errors.accessStartsAt);
  for (const {instant} of choices) assert.equal(resolveAccess({...fold,accessStartsAt:instant},afterDark).limits.accessStartsAt,instant);
});
