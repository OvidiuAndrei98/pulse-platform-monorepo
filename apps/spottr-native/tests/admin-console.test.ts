import test from "node:test";
import assert from "node:assert/strict";
import {
  ConsoleModel,
  accessData,
  actions,
  blankId,
  fields,
  formatValue,
  needsTestSetup,
  type Row,
} from "@packages/app-core/admin/console";

const user = "11111111-1111-4111-8111-111111111111";
test("session-only admin access is exclusive to verified test responses", () => {
  const session = {
    state: "verified",
    permissions: ["overview"],
    environment: "test",
    expires: new Date(Date.now() + 300000).toISOString(),
    stagingSession: true,
  };
  assert.equal(accessData(session).stagingSession, true);
  assert.throws(() => accessData({ ...session, environment: "live" }));
  assert.throws(() => accessData({ ...session, environment: "unknown" }));
  assert.throws(() => accessData({ ...session, state: "denied" }));
  assert.throws(() => accessData({ ...session, stagingSession: "true" }));
  assert.throws(() =>
    accessData({ ...session, expires: new Date(0).toISOString() }),
  );
});
test("the setup hint only appears for an unconfigured test account", () => {
  const setup = { state: "unconfigured", environment: "test", permissions: [] };
  assert.equal(needsTestSetup(accessData(setup)), true);
  assert.equal(needsTestSetup(), false);
  for (const change of [
    { environment: "live" },
    { environment: "unknown" },
    { state: "mfa" },
    { state: "denied" },
  ]) {
    assert.equal(needsTestSetup(accessData({ ...setup, ...change })), false);
  }
});
const access = accessData({
  state: "verified",
  role: "owner",
  permissions: ["claim", "financial", "flag", "manage"],
  environment: "test",
  expires: new Date(Date.now() + 300000).toISOString(),
});
const row: Row = {
  kind: "registry",
  id: blankId,
  state: "",
  title: "controls",
};
test("no stale controls or cross-account data after authorization loss", async () => {
  let forbidden = false;
  const m = new ConsoleModel(
    async () => {
      if (forbidden) throw Object.assign(Error(), { status: 403 });
      return {
        rows: [row],
        checkedAt: new Date(Date.now() - 180000).toISOString(),
      };
    },
    access,
    user,
    () => {},
    { view: "controls" },
  );
  await m.send();
  assert.equal(m.canWrite, false);
  forbidden = true;
  await m.send();
  assert.equal(m.data, undefined);
  assert.equal(m.error, "denied");
});
test("preview is mandatory, scoped and invalidated on error", async () => {
  let count = 0;
  const m = new ConsoleModel(
    async (op) => {
      if (op === "transition" && ++count > 1)
        throw Object.assign(Error(), { status: 409 });
      return {
        rows: [{ ...row, target: user }],
        checkedAt: new Date().toISOString(),
      };
    },
    access,
    user,
    () => {},
    { view: "controls" },
  );
  await m.send();
  m.start(row, "configure");
  m.change({
    ...m.command!,
    options: {
      ...m.command!.options,
      subject: user,
      audience: "platform",
      mode: "feature",
    },
  });
  assert.equal(m.command?.options?.subject, "");
  assert.equal(m.command?.options?.module, "groupBooking");
  assert.deepEqual(
    fields(m.command!, { ...access, permissions: ["flag"] })[0]?.choices,
    ["feature"],
  );
  await Promise.all([m.send(m.command), m.send(m.command)]);
  assert.equal(count, 1);
  assert.equal(m.command?.action, "activate");
  await m.send(m.command);
  assert.equal(m.preview, undefined);
  assert.equal(m.error, "stale");
});
test("financial actions respect case state and incomplete evidence", () => {
  const incident: Row = {
    ...row,
    kind: "incident",
    state: "claimed",
    title: "payment",
    owner: user,
  };
  assert.deepEqual(actions(incident, access, user), ["snooze"]);
  assert.deepEqual(
    actions(
      { ...incident, facts: [{ key: "cleared", value: "2026-03-01" }] },
      access,
      user,
    ),
    ["resolve"],
  );
  assert.deepEqual(
    actions(incident, { ...access, permissions: ["claim"] }, user),
    [],
  );
  assert.equal(formatValue("paidBani", "", false), "Unknown");
  assert.equal(formatValue("paidBani", "0", false), "0.00 RON");
});
