const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, globals) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, setTimeout, clearTimeout, AbortController, ...globals });
  return exports;
}

const origin = "https://dev.spottr.ro";
const api = "https://api-staging.spottr.ro/api/v1";
const home = path.join(__dirname, "../src/features/events/home/stagingWake.ts");
const client = require.resolve("@packages/api-client/staging-wake");
function fixture(fetch, globals) {
  const wake = load(client, { fetch, ...globals });
  const web = load(home, { fetch, ...globals, require: name => {
    assert.equal(name, "@packages/api-client/staging-wake");
    return wake;
  } });
  const config = web.webWakeConfig(origin, api, "abc123test", "phone");
  return { ...web, config };
}

const config = env => load(path.join(__dirname, "../next.config.ts"), { process: { env } }).default;

test("only the hosted staging branch can use the public wake defaults", () => {
  const stage = { VERCEL: "1", VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "staging" };
  const { env } = config(stage);
  assert.equal(env.NEXT_PUBLIC_STAGING_WEB, "1");
  assert.ok(fixture().webWakeConfig(origin, env.NEXT_PUBLIC_API_URL,
    env.NEXT_PUBLIC_STAGING_WAKE_API_ID, env.NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID));
  for (const override of [
    { VERCEL_ENV: "production" }, { VERCEL_GIT_COMMIT_REF: "main" },
    { VERCEL: undefined }, { NEXT_PUBLIC_STAGING_WAKE_API_ID: "abc123test" },
    { EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID: "phone" }, { NEXT_PUBLIC_STAGING_WAKE_API_ID: "" },
    { NEXT_PUBLIC_STAGING_WAKE_API_ID: "not-an-id", NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID: "web" },
  ]) {
    const disabled = config({ ...stage, ...override });
    assert.equal(disabled.env.NEXT_PUBLIC_STAGING_WEB, "0");
    assert.equal(disabled.env.NEXT_PUBLIC_STAGING_WAKE_API_ID, undefined);
    assert.equal(disabled.env.NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID, undefined);
    assert.equal(disabled.rewrites, undefined);
  }
});

test("only staging web gets the fixed health rewrite, even with Vercel fallback", async () => {
  const branch = { VERCEL: "1", VERCEL_GIT_COMMIT_REF: "staging",
    EXPO_PUBLIC_STAGING_WAKE_API_ID: "abc123test", EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID: "phone" };
  const enabled = config(branch);
  assert.equal(enabled.env.NEXT_PUBLIC_API_URL, api);
  assert.equal(enabled.env.NEXT_PUBLIC_STAGING_WEB, "1");
  assert.equal(enabled.env.NEXT_PUBLIC_STAGING_WAKE_API_ID, "abc123test");
  assert.equal(enabled.env.NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID, "phone");
  assert.equal(config({ ...branch, NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID: "web" }).env.NEXT_PUBLIC_STAGING_WAKE_CLIENT_ID, "web");
  const rules = await enabled.rewrites();
  assert.equal(rules.length, 1);
  assert.equal(rules[0].source, "/_spottr/staging-health");
  assert.equal(rules[0].destination, "https://api-staging.spottr.ro/health");
  for (const env of [{}, { ...branch, EXPO_PUBLIC_STAGING_WAKE_CLIENT_ID: "" },
    { ...branch, CAPACITOR_BUILD: "true" }, { ...branch, SPOTTR_SIMULATOR_NEXT: "1" },
    { ...branch, NEXT_PUBLIC_API_URL: "https://api.spottr.ro/api/v1" },
    { ...branch, VERCEL_GIT_COMMIT_REF: "main", NEXT_PUBLIC_API_URL: api }]) {
    assert.equal(config(env).env.NEXT_PUBLIC_STAGING_WEB, "0");
    assert.equal(config(env).rewrites, undefined);
  }
});

test("origin, API target, IDs and gateway status must all match", () => {
  const { webWakeConfig, gatewayUnavailable, config } = fixture();
  assert.equal(config.health, origin + "/_spottr/staging-health");
  assert.equal(config.start, "https://abc123test.execute-api.eu-central-1.amazonaws.com/start");
  for (const value of ["https://spottr.ro", origin + ".invalid", "http://localhost:3000"])
    assert.equal(webWakeConfig(value, api, "abc123test", "phone"), null);
  assert.equal(webWakeConfig(origin, "https://api.spottr.ro/api/v1", "abc123test", "phone"), null);
  assert.equal(webWakeConfig(origin, api), null);
  assert.equal(webWakeConfig(origin, api, "bad.url", "phone"), null);
  for (const status of [401, 403, 404, 429, 500, 504, "503", undefined]) assert.equal(gatewayUnavailable({ status }), false);
  for (const status of [502, 503]) assert.equal(gatewayUnavailable({ status }), true);
});

test("a hidden HTTP status needs independent confirmation, never a guess from an offline error", async () => {
  let reply;
  const requests = [];
  const { config, confirmGatewayFailure } = fixture(async (url, options) => {
    requests.push({ url, options });
    if (!reply) throw new TypeError("offline");
    return reply;
  });
  for (const status of [undefined, 200, 500, 502, 503]) {
    reply = status && new Response(null, { status });
    assert.equal(await confirmGatewayFailure(config, new AbortController().signal), [502, 503].includes(status));
  }
  assert.equal(await confirmGatewayFailure(config, AbortSignal.abort()), false);
  assert.equal(requests.length, 5);
  for (const { url, options } of requests) {
    assert.equal(url, config.health);
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers, undefined);
    assert.equal(options.cache, "no-store");
  }
});

test("health checks require a healthy body, stop on close and cannot repeat the start", async () => {
  const calls = [], results = [];
  let ready = false;
  const { config, watchHealth } = fixture(async (url, options) => {
    calls.push([url, options.method]);
    return Response.json({ status: ready ? "healthy" : "unhealthy" });
  });
  const complete = value => results.push(value);
  const close = watchHealth(config, Date.now() + 180000, complete);
  close();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(results, []);
  watchHealth(config, Date.now() - 1, complete);
  assert.deepEqual(results, [false]);
  ready = true;
  watchHealth(config, Date.now() + 180000, complete);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(results, [false, true]);
  assert.deepEqual(calls, [[config.health, undefined], [config.health, undefined]]);
});
