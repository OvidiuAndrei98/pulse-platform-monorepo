import test from "node:test";
import assert from "node:assert/strict";
import { probe } from "./admin-probe.mjs";

test("the independent receiver gets a minimal outage signal and a recovery", async () => {
  const messages = [];
  let online = false;
  const call = async (target, options) => {
    if (options.method === "POST") {
      assert.equal(target.host, "receiver.invalid");
      messages.push(JSON.parse(options.body));
      return new Response(null, { status: 204 });
    }
    if (!online) throw Error("offline");
    return Response.json({ status: "healthy", time: new Date().toISOString() });
  };
  assert.equal(await probe("test", "https://receiver.invalid/", call), false);
  online = true;
  assert.equal(await probe("test", "https://receiver.invalid/", call), true);
  assert.deepEqual(
    messages.map((x) => x.up),
    [false, true],
  );
  assert.deepEqual(Object.keys(messages[0]), [
    "service",
    "environment",
    "up",
    "at",
  ]);
  await assert.rejects(
    probe(
      "test",
      "https://receiver.invalid/",
      async () => new Response(null, { status: 503 }),
    ),
  );
});
