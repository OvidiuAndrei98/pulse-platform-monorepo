const { test } = require("node:test");
const assert = require("node:assert/strict");
const { modules } = require("./helpers/qaHarness.cjs");
const { walletDestination, walletProvider } = modules().load("components/tickets/walletProvider");
const root = "https://api.example.test/api/v1";

test("provider depends on ticket configuration, platform and Apple badge license setup", () => {
  const available = ["apple", "google"];
  assert.equal(walletProvider([], "web", "Android"), undefined);
  assert.equal(walletProvider(available, "ios", "iPhone"), undefined);
  assert.equal(walletProvider(available, "ios", "iPhone", "//remote.test/badge.svg"), undefined);
  assert.equal(walletProvider(available, "web", "iPhone", "/wallet/ro.svg"), "apple");
  assert.equal(walletProvider(available, "web", "Android", "/wallet/ro.svg"), "google");
  assert.equal(walletProvider(["google"], "web", "iPhone"), undefined);
});

test("only provider-controlled HTTPS destinations may open", () => {
  const apple = root + "/wallet/download?token=test";
  const google = "https://pay.google.com/gp/v/save/test";
  assert.equal(walletDestination("apple", apple, root), apple);
  assert.equal(walletDestination("google", google, root), google);
  for (const [provider,value] of [
    ["apple",root+"/wallet/download"], ["apple",apple+"&token=other"],
    ["apple",apple.replace("https:","http:")], ["apple",apple.replace("api.","fake.")],
    ["google",apple], ["google",google+"#test"], ["google",google+"?other=true"],
    ["google",google.replace("pay.","pay.google.com@")],["google","https://pay.google.com/login"],
  ]) assert.throws(()=>walletDestination(provider,value,root));
});
