// Check the actual page edges, including both sides of each responsive breakpoint.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const origin = new URL(process.env.NAVIGATION_TEST_URL || "http://127.0.0.1:8085");
if (!["localhost", "127.0.0.1"].includes(origin.hostname) || origin.protocol !== "http:") {
  throw Error("A local HTTP server is required");
}

function installGuest() {
  if (window.top !== window || !["localhost", "127.0.0.1"].includes(location.hostname)) return;
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.origin);
    if (url.pathname.includes("/api/v1/")) return Response.json([]);
    return original(input, init);
  };
}

function measure() {
  const page = document.querySelector(".app-page-spacing");
  const style = getComputedStyle(page);
  return {
    left: parseFloat(style.paddingLeft),
    right: parseFloat(style.paddingRight),
    top: page.getBoundingClientRect().top + parseFloat(style.paddingTop),
    overflow: document.documentElement.scrollWidth > innerWidth,
  };
}

withBrowser(async ({ call, evaluate, until, delay }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + installGuest.toString() + ")()" });
  for (const path of ["/login", "/register", "/forgot-password", "/reset-password", "/events", "/legal/privacy", "/legal/terms"]) {
    await call("Page.navigate", { url: new URL(path, origin).href });
    await until("location.pathname === " + JSON.stringify(path) + " && document.querySelector('.app-page-spacing') && document.readyState==='complete'", 30000);
    for (const width of [320, 390, 759, 760, 768, 1299, 1300, 1440]) {
      await call("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 600 });
      await delay(110);
      const state = await evaluate("(" + measure.toString() + ")()");
      const edge = width < 760 ? 20 : width < 1300 ? 24 : 32;
      assert.deepEqual(state, { left: edge, right: edge, top: 24, overflow: false }, path + " at " + width);
    }
    console.log("PASS", path, "page insets and horizontal overflow");
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
