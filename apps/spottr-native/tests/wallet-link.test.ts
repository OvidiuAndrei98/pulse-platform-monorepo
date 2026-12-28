import test from "node:test";
import assert from "node:assert/strict";
import { walletLink, walletProvider, qrMargin } from "../src/profile/walletLink";

const base = "https://api.example.test/api/v1";
const google = "https://pay.google.com/gp/v/save/abc.def.ghi";
const apple = base+"/wallet/download?token=test-url_123";
test("exposes only the configured platform action with a presentable credential", () => {
  assert.equal(walletProvider("android",[],false),undefined);
  assert.equal(walletProvider("ios",["google","apple"],false),undefined);
  assert.equal(walletProvider("ios",["google","apple"],true),"apple");
  assert.equal(walletProvider("android",["apple","google"],false),"google");
  assert.equal(walletProvider("web",["apple"],true),undefined);
});
test("rejects insecure, cross-origin or redirected pass links and unrelated Google pages", () => {
  assert.equal(walletLink({url:apple},"apple",base),apple);
  assert.equal(walletLink({url:google},"google",base),google);
  for (const url of [apple.replace("https:","http:"),apple.replace("api.","spoof."),apple+"&token=other",apple+"#redirect",
    apple.replace("wallet","other"),apple.replace("https://","https://user@"),google,""]) {
    assert.equal(walletLink({url},"apple",base),undefined);
  }
  for (const url of [google.replace(".com",".com.example.test"),google+"?other",google.replace("save","other"),apple]) {
    assert.equal(walletLink({url},"google",base),undefined);
  }
});
test("SVG quiet zone is at least four modules for the shortest possible QR", () => {
  for (const size of [118,160,202,240]) assert.ok(qrMargin(size)>=size*4/21);
});
