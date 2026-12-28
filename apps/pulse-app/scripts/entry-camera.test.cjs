const { test } = require("node:test");
const assert = require("node:assert/strict");
const { modules, hooks, settle } = require("./helpers/qaHarness.cjs");

test("Studio retains a single live stream across fresh reads and pauses decoding behind a sheet", async () => {
  const h = hooks();
  const streams = [], scans = [];
  const { EntryCamera } = modules({
    react: h.react,
    "react-i18next": { useTranslation: () => ({ t: x => x, i18n: { language: "en" } }) },
    "@/lib/native/platform": { isNativePlatform: () => false },
    "@/components/tickets/webQrCamera": {
      startWebQrCamera: async (target, signal, read) => {
        streams.push({ signal, read });
      },
    },
  }, { AbortController, window: new EventTarget(), document: new EventTarget(), queueMicrotask }).load("features/studio/EntryCamera");
  let enabled = true;
  h.render(() => EntryCamera({ enabled, onRead: value => scans.push(value) }));
  await settle();
  streams[0].read("first");
  assert.equal(streams[0].signal.aborted, false, "reading must not tear down the stream");
  enabled = false;
  h.render();
  streams[0].read("hidden");
  enabled = true;
  h.render();
  streams[0].read("next");
  assert.deepEqual(scans, ["first", "next"]);
  assert.equal(streams.length, 1);
  h.unmount();
  assert.equal(streams[0].signal.aborted, true);
});


class ApiError extends Error {
  constructor(status) {
    super();
    this.status = status;
  }
}

function admission(overrides = {}) {
  const h = hooks();
  const calls = [], feedback = [];
  const access = {
    scope: "staff:edition", online: true, endsAt: "2099-01-01",
    request: async () => ({status:"valid"}), expired: () => {}, ...overrides,
  };
  const globals = {
    AbortController, crypto: require("node:crypto").webcrypto, window: {},
    navigator: { vibrate: pattern => feedback.push(pattern) },
    document: { hidden:false, hasFocus: () => true },
  };
  const { useEntryAdmission } = modules({
    react: h.react,
    "@packages/api-client/client": {ApiError},
  }, globals).load("features/scanner/useEntryAdmission");
  const render = () => h.render(() => useEntryAdmission({
    ...access, request(attempt,signal) {calls.push(attempt);return access.request(attempt,signal);},
  }));
  return {render, calls, feedback, access, unmount: h.unmount};
}

test("a timeout holds scanning until the same operation is reconciled, without duplicate feedback", async () => {
  const reader=admission({request:async()=>{throw new TypeError("disconnected");}});
  reader.render().camera("a".repeat(64));
  await settle();
  assert.equal(reader.render().result.status,"uncertain");
  reader.render().next();
  reader.render().manual("1234 5678 9012");
  reader.render().camera("b".repeat(64));
  assert.equal(reader.calls.length,1);
  reader.access.request=async()=>({status:"valid",replayed:true});
  reader.render().retry();
  await settle();
  assert.equal(reader.calls.length,2);
  assert.equal(reader.calls[0].attemptId,reader.calls[1].attemptId);
  assert.equal(reader.render().result.status,"valid");
  assert.equal(reader.render().continuous,false);
  assert.deepEqual(reader.feedback,[]);
  reader.unmount();
});

test("test mode and offline manual codes never send a real admission", async () => {
  const reader=admission({startsAt:"2098-01-01"});
  reader.render().camera("SPOTTR:CAMERA:TEST");
  assert.equal(reader.render().result.status,"test");
  reader.render().next();
  reader.render().camera("a".repeat(64));
  assert.equal(reader.render().result.status,"test_only");
  reader.render().next();
  reader.access.startsAt="2020-01-01";
  reader.access.online=false;
  reader.render().manual("1234 5678 9012");
  assert.equal(reader.render().result.status,"online_only");
  assert.equal(reader.calls.length,0);
  assert.deepEqual(reader.feedback,[]);
  reader.unmount();
});

test("revoked access cannot leave an old credential available for retry",async()=>{
  let expired=0;
  const reader=admission({expired:()=>{expired++;},request:async()=>{throw new ApiError(403);}});
  reader.render().manual("1234 5678 9012");
  await settle();
  assert.equal(expired,1);
  assert.equal(reader.render().validating,false);
  reader.render().retry();
  assert.equal(reader.calls.length,1);
  assert.deepEqual(reader.feedback,[]);
  reader.unmount();
});
