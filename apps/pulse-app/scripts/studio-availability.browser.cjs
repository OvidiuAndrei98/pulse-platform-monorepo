// Real Studio routes, isolated event capacity and reservations.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

withBrowser(async ({ call, evaluate, until, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: `
    const { language, cloakroom } = JSON.parse(decodeURIComponent(location.hash.slice(1)));
    localStorage.setItem("pulse_token", "studio-browser-test");
    localStorage.setItem("i18nextLng", language);
    (${install.toString()})({count: 5, capacity: 50, poster: "/party-event.webp", language, cloakroom});
  ` });
  for (const [client, port] of [["expo", 8083], ["next", 8085]]) {
    for (const [width, occupied, reserved, label, language = "ro", zones = 1, capacity = 22] of [
      [390, 0, 0, "22 de locuri libere"],
      [375, 0, 0, "Configurează", "ro", 0, 0],
      [360, 0, 0, "Închisă", "ro", 1, 0],
      [390, 22, 0, "Plină"],
      [320, 0, 0, "22 de locuri libere"],
      [320, 20, 1, "1 loc liber"],
      [320, 16, 2, "4 locuri libere"],
      [390, 22, 0, "Full", "en"],
      [1194, 21, 1, "Plină"],
      [1194, 14, 1, "7 free places", "en"],
    ]) {
      await call("Emulation.setDeviceMetricsOverride", { width, height: 844, mobile: width < 760, deviceScaleFactor: 1 });
      const fixture = { language, cloakroom: { capacity, zones, occupied, reserved, storedItems: occupied } };
      const url = "http://127.0.0.1:" + port + "/studio?case=" + width + "-" + occupied + "-" + language;
      await call("Page.navigate", { url: url + "#" + encodeURIComponent(JSON.stringify(fixture)) });
      await until("window.operations?.length && document.querySelector('[data-testid=" + (client === "expo" ? "flow-home-live" : "studio-live") + "]')", 40000);
      await delay(700);
      const text = await evaluate("document.body.innerText");
      await capture("availability-" + client + "-" + width + "-" + occupied + "-" + language);
      assert.ok(text.includes(label), client + " expected " + label + " in " + text);
      if (width >= 760 && reserved) assert.ok(text.includes(language === "ro" ? "1 rezervat" : "1 reserved"));
      assert.ok(!text.includes("din 22 libere") && !text.includes("of 22 free"));
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
      if (width < 760 && language === "ro") {
        assert.ok(await evaluate(`Array.from(document.querySelectorAll("[data-testid='flow-wardrobe'] *")).some(el => {
          if (el.childElementCount || el.textContent !== "Garderobă") return false;
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getClientRects().length === 1;
        })`), client + " wrapped the cloakroom title at " + width);
      }
      console.log(client, width, label);
    }
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });
