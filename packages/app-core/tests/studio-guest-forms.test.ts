import { strict as assert } from "node:assert";
import { test } from "node:test";
import { promoIssues, stepInvitationCount, validInvitationCount } from "../src/studio/guestForms";

test("the invitation stepper and manual entry use the API batch bounds", () => {
  for (const value of ["1", "12", "100"]) assert.ok(validInvitationCount(value));
  for (const value of ["", "0", "1.5", "-1", "101"]) assert.ok(!validInvitationCount(value));
  assert.equal(stepInvitationCount("", 1), "1");
  assert.equal(stepInvitationCount("1", -1), "1");
  assert.equal(stepInvitationCount("99", 1), "100");
  assert.equal(stepInvitationCount("100", 1), "100");
});

test("promo codes allow optional limits and reject invalid or duplicate entries", () => {
  assert.ok(!Object.values(promoIssues("VIP_20", "90", "", false)).some(Boolean));
  assert.ok(!Object.values(promoIssues("VIP-20", "1", "2147483647", false)).some(Boolean));
  assert.equal(promoIssues("VIP", "10", "", true).code, "mDuplicate");
  assert.equal(promoIssues("A!", "91", "2147483648", false).code, "mCodeHint");
  assert.equal(promoIssues("VIP", "91", "", false).discount, "mDiscountRange");
  assert.equal(promoIssues("VIP", "20", "2147483648", false).limit, "mLimitRange");
  assert.equal(promoIssues("VIP", "20", "0", false).limit, "mLimitRange");
});

test("a custom period requires an end strictly after the start", () => {
  const start = "2030-06-05T20:00:00+03:00";
  const validate = (end: string) => promoIssues("VIP", "10", "", false, { start, end }).period;
  for (const end of ["", start, "2030-06-05T16:59:00Z"]) assert.equal(validate(end), "mTimeRange");
  assert.equal(validate("2030-06-05T17:01:00Z"), undefined);
});
