// Both clients, isolated Studio data. Run with Expo Web on 8083 and Next on 8085.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

function liveFixtures() {
  const request = window.fetch;
  const setup = new URLSearchParams(location.search);
  const states = setup.has("states");
  window.historyRequests = [];
  if (setup.has("chart")) {
    // Trigger the regular Expo polling callback or Next focus refresh on demand.
    const timer = window.setInterval.bind(window);
    const clear = window.clearInterval.bind(window);
    const polls = new Map();
    window.setInterval = (fn, delay, ...args) => {
      const handle = timer(fn, delay, ...args);
      if (delay === 15000) polls.set(handle, fn);
      return handle;
    };
    window.clearInterval = handle => { polls.delete(handle); clear(handle); };
    window.advance = seconds => {
      window.seconds = seconds;
      if (polls.size) polls.forEach(refresh => refresh());
      else window.dispatchEvent(new Event("focus"));
    };
  }
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const latest = Array.from({ length: 4 }, (_, i) => ({
    ticketId: id(80 + i), ticketType: i === 1 ? "VIP access" : "General access",
    validatedAt: new Date(Date.now() - 60000 * (1 + i)).toISOString().replace(/\.\d{3}Z$/, ".936421Z"),
    scannedBy: { kind: "user", name: "Gate staff", userId: id(55) },
  }));
  window.fetch = async (input, options) => {
    const route = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    if (!route) return request(input, options);
    if (states) {
      if (window.holdCancellation && route.endsWith("/cancellation-request")) {
        await new Promise(resolve => { window.releaseCancellation = resolve; });
      }
      if (route.endsWith("/scans")) window.historyRequests.push(route);
      if (route === "/wardrobe/events" || route === "/dashboard/ticket-validation/events") {
        const list = await (await request("/api/v1/dashboard/events")).json();
        return Response.json(list.filter(e => e.id === id(12) || route === "/wardrobe/events" && e.id === id(51))
          .map(e => ({ ...e, canManage: true, location: e.locationName })));
      }
      if (route.startsWith("/wardrobe/events/")) {
        const eventId = route.split("/")[3];
        const ended = eventId === id(51);
        return Response.json({ eventId, title: ended ? "Last night" : "Sunrise 2", canManage: true,
          canRecover: true, accepting: false, eventEnded: ended, unclaimedCount: 0, unclaimedItems: 0,
          zones: [], staff: [], deposits: [], nextCursor: "", audit: [] });
      }
      if (route.endsWith("/staff") && route.includes(id(12))) return Response.json([]);
      if (route.endsWith("/operations") && setup.has("offlineTest")) return Response.json({}, {status:503});
      if (route.endsWith("/operations") && setup.has("denied")) return Response.json({}, {status:403});
      if (route.endsWith("/operations") && route.includes(id(12)) && setup.has("hold")) {
        await new Promise(resolve => { window.releaseOverview = resolve; });
      }
      if (route === "/dashboard/events") {
        const list = await (await request(input, options)).json();
        const last = list.find(e => e.id === id(51));
        last.bannerUrl = "/party-event.webp";
        if (setup.has("transition")) {
          const changing = list.find(e => e.id === id(12));
          const start = window.start ??= Date.now() + 5000;
          changing.startTime = new Date(start).toISOString();
          changing.endTime = new Date(start + 4500).toISOString();
        }
        if (setup.has("foreign")) last.organizerId = id(98);
        if (setup.has("cancelled")) last.status = "cancelled";
        return Response.json(list);
      }
    }
    if (setup.has("restricted") && route.endsWith("/cancellation-request")) {
      return Response.json({status:"pending", eventId:id(10)});
    }
    if (route.endsWith("/staff")) return Response.json(["Alex QA", "Elena QA", "Mara QA", "Dan QA"].map((username, i) => ({
      id: id(40 + i), username, email: "", online: setup.has("unknown") ? undefined : i < 3,
    })));
    if (route.endsWith("/scans")) {
      window.historyReads = (window.historyReads ?? 0) + 1;
      return Response.json({ totalScans: window.admitted || 84, scans: latest });
    }
    if (route.endsWith("/tickets/search") && JSON.parse(options.body).status === "checked_in") {
      if (setup.has("restricted")) return Response.json({}, {status:403});
      if (setup.has("delay")) await new Promise(resolve => { window.releaseRegistry = resolve; });
      return Response.json({ totalScanned: 84, totalTickets: 138, tickets: latest.map((row, i) => ({
        // The registry uses RFC3339, while the history above uses RFC3339Nano.
        ...row, validatedAt: row.validatedAt.split(".")[0] + "Z",
        holder: ["Alex I.", "Elena B.", "Mara P.", "Dan C."][i],
      })).reverse() });
    }
    const result = await request(input, options);
    if (route.endsWith("/operations") && result.ok) {
      const row = await result.json();
      if (states && setup.has("transition") && row.eventId === id(12)) {
        window.phaseRequests = (window.phaseRequests ?? 0) + 1;
        if (window.lateScan) return Response.json({ ...row, scans: { ...row.scans, totalScanned: 1 } });
      }
      if (states && (row.eventId === id(12) || row.eventId === id(51) && !setup.has("populated"))) {
        return Response.json({ ...row, members: 0, totalTicketsSold: 0, totalRevenueBani: 0,
          scans: { ...row.scans, totalTickets: 0, totalScanned: 0, staff: 0, links: 0, invitations: { used: 0, issued: 0 } },
          cloakroom: { ...row.cloakroom, zones: window.cloakroomConfigured ? 1 : 0,
            capacity: window.cloakroomConfigured ? 34 : 0, occupied:0, storedItems:0 } });
      }
      const empty = row.eventId === id(11);
      const full = setup.has("full");
      const total = empty || states && row.eventId === id(13) && !setup.has("early") ? 0 : window.admitted || 84;
      const minutes = [0,1,1,2,1,0,1,2,0,1,2,1,2,3,1];
      const clockMinutes = empty || setup.has("quiet") ? Array(60).fill(0)
        : [...Array(10).fill(0), 30, ...Array(34).fill(0), ...minutes];
      if (setup.has("chart")) {
        const seconds = window.seconds ?? 12;
        const peak = seconds >= 600;
        const offset = Math.floor((seconds % 600) / 60);
        clockMinutes.fill(0);
        clockMinutes.splice((peak ? 45 : 48) - offset, peak ? 15 : 3,
          ...(peak ? [20,1,3,2,2,4,1,0,3,1,2,0,4,2,1] : [3,4,1]));
        if (seconds >= 735) clockMinutes[61 - offset] = 1;
        row.asOf = new Date(Date.parse("2035-01-01T01:35:00+02:00") + 1000 * seconds).toISOString();
        window.renderedClock = seconds;
      }
      return Response.json({ ...row, members: 4, totalTicketsSold: 126, totalRevenueBani: full ? 123456789000 : 126000,
        scans: { ...row.scans, totalTickets: empty ? 126 : 138, totalScanned: total, staff: 4, links: 2,
          invitations: {used: empty ? 0 : 8, issued: empty ? 0 : 12},
          minutes: empty || setup.has("quiet") ? Array(15).fill(0) : minutes,
          clockMinutes: setup.has("shortSeries") ? undefined : clockMinutes,
          hour: setup.has("shortSeries") ? undefined : Array(24).fill(empty ? 0 : 2) },
        cloakroom: { ...row.cloakroom, zones:empty ? 0 : 1, capacity:empty ? 0 : full ? 200 : 50, occupied:empty ? 0 : full ? 200 : 32 } });
    }
    if (setup.has("full") && route === "/dashboard/events") {
      const list = await result.json();
      list[0].title = "Festivalul de muzică electronică și arte vizuale • Ediția de iarnă";
      return Response.json(list);
    }
    return result;
  };
}

withBrowser(async ({ call, evaluate, until, capture, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); const qaLanguage = new URLSearchParams(location.search).get('qaLang') || 'ro';" +
    "localStorage.setItem('i18nextLng',qaLanguage); (" +
    install.toString() + ")({count:location.search.includes('states') ? 13 : 5,finance:true,capacity:150,scans:1,language:qaLanguage,poster:'/party-event.webp'," +
    "hour: location.search.includes('shortSeries') ? undefined : [...Array(23).fill(0),1]}); (" + liveFixtures.toString() + ")();" });
  const el = id => "[...document.querySelectorAll('[data-testid=\"" + id + "\"]')].find(n=>n.offsetWidth)";
  const tap = async id => {
    await until(el(id));
    await evaluate(el(id) + ".click()");
    await delay(400);
  };
  for (const client of ["expo", "next"]) {
    if (process.argv[2] && !process.argv[2].startsWith("--") && process.argv[2] !== client) continue;
    const expo = client === "expo";
    const base = expo ? "http://127.0.0.1:8083" : "http://127.0.0.1:8085";
    const open = async (id, ready, query = "", language = "ro") => {
      await call("Page.navigate", { url: base + "/studio/event?eventId=00000000-0000-4000-8000-0000000000" + id +
        "&section=summary&from=studio-events&qaRole=organizer&qaLang=" + language + query });
      await until(el(ready), 45000);
      await delay(500);
    };
    const visibility = async hidden => evaluate(`(() => {
      Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true });
      Object.defineProperty(document, 'visibilityState', { value: '${hidden ? "hidden" : "visible"}', configurable: true });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    })()`);
    const dock = el(expo ? "flow-tab-events" : "studio-events");
    const selected = id => el(id) + ".getAttribute('" + (expo ? "aria-selected" : "aria-pressed") + "') === 'true'";
    const checkEntryHeading = async () => {
      const gap = await evaluate(`(() => {
        const card = ${el("live-overview")}.firstElementChild;
        const label = card.firstElementChild.firstElementChild;
        return label.getBoundingClientRect().top - card.getBoundingClientRect().top;
      })()`);
      assert.ok(gap >= 14 && gap <= 17, client + " Entries heading top inset " + gap);
    };
    const checkRange = async () => {
      await checkEntryHeading();
      const bounds = await evaluate(`(() => {
        const left = ${el("admission-quarter")}.getBoundingClientRect();
        const right = ${el("admission-hour")}.getBoundingClientRect();
        const control = ${expo ? el("admission-range") : el("admission-hour") + ".parentElement"}.getBoundingClientRect();
        const card = ${el("live-bars")}.parentElement.getBoundingClientRect();
        return [control.width, control.height, control.top - card.top, card.right - control.right,
          left.height, right.height, left.width, right.width].map(Math.round);
      })()`);
      assert.deepEqual(bounds, [114, 36, 7, 8, 44, 44, 54, 54], client + " interval " + bounds);
    };
    if (process.argv.includes("--entry-history")) {
      await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, mobile:true, deviceScaleFactor:1 });
      await open(10, "live-history");
      const more = expo ? "flow-edition-manageEvent" : "studio-edition-manage";
      const registry = expo ? el("scanner-history-screen") : "document.querySelector('dialog[open]')";
      const checkHistory = async (trigger, source) => {
        await tap(trigger);
        await until(el(expo ? "scanner-history-screen" : "scanner-history-refresh"));
        await delay(450);
        const title = await evaluate(registry + ".innerText.split('\\n').slice(0, 3)");
        await capture("studio-history-" + client + "-" + trigger);
        if (expo) await tap("scanner-history-back");
        else await evaluate("window.history.back()");
        await until("!(" + registry + ")");
        await delay(400);
        await until(el(source));
        assert.ok(!await evaluate(el("event-more-team")), "Back does not reopen More");
        return title;
      };
      const title = await checkHistory("live-history", "live-history");
      await tap(more);
      await until(el("event-more-history"));
      assert.match(await evaluate(el("event-more-history") + ".innerText"), /Istoric intrări/);
      assert.match(await evaluate(el("event-more-scans") + ".innerText"), /Scanare și statistici/);
      await capture("studio-entry-menu-" + client);
      assert.deepEqual(await checkHistory("event-more-history", "live-history"), title);
      await tap(more);
      await tap("event-more-scans");
      await until(el("flow-report-tickets"), 25000);
      await capture("studio-scan-tools-" + client);
      assert.deepEqual(await checkHistory("flow-report-history", "flow-report-tickets"), title);
      if (expo) {
        await tap("flow-report-tickets");
        await until(el("flow-roster"));
        await tap("flow-back");
        await until(el("flow-report-tickets"));
        await tap("flow-report-statistics");
        await until(el("flow-report-body"));
        await evaluate(el("flow-report-body") + ".closest('[data-testid=flow-report-scans]').querySelector('[data-testid=flow-back]').click()");
        await until("!(" + el("flow-report-body") + ")");
        await delay(400);
        await until(el("flow-report-tickets"));
        await tap("flow-back");
        await until(el("live-history"));
      } else {
        await tap("studio-event-back");
        await until(el("live-history"));
      }
      console.log("PASS", client, "same history from summary, More and scan tools, return to source");
      continue;
    }
    if (process.argv.includes("--routes")) {
      await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, mobile:true, deviceScaleFactor:1 });
      const ref = n => "00000000-0000-4000-8000-0000000000" + n;
      const back = expo ? "flow-back" : "studio-event-back";
      const fromList = async (n, ready) => {
        await call("Page.navigate", { url: base + "/studio/events?states&qaLang=en&qaRole=organizer" });
        await until(dock, 30000);
        if (n === 51) await tap(expo ? "studio-tab-past" : "catalog-past");
        if (!expo && n === 51) {
          const last = "document.querySelector('a[href*=\"" + ref(n) + "\"]')";
          await until(last);
          await evaluate(last + ".click()");
        } else await tap((expo ? "flow-event-row-" : "poster-") + ref(n));
        await until(el(ready), 30000);
        assert.ok(!await evaluate(dock));
        await tap(back);
        await until(dock, 20000);
      };
      await fromList(10, "live-overview");
      await fromList(12, "upcoming-overview");
      await fromList(51, "completed-overview");
      console.log(client, "Active, Past, Back and navbar");
      const snapshot = () => evaluate(`(() => {
        const page = ${el("flow-management")};
        const edit = ${el("event-check-edit")};
        return [page.scrollTop, page.scrollHeight, ${el("event-review")}.innerText,
          edit && getComputedStyle(edit).opacity, Boolean(${el("live-invite-new")})];
      })()`);
      for (const [action, target] of [
        ["event-check-edit", expo ? "flow-input-name" : "studio-editor-details"],
        ["event-check-tickets", expo ? "flow-tier-0" : "studio-tier-0"],
        ["event-check-team", expo ? "flow-team-addTeammate" : "studio-addTeammate"],
        ["event-check-wardrobe", expo ? "flow-capacity" : "studio-setup"],
        ["event-check-offline", expo ? "flow-prepare" : "studio-prepare"],
        ["live-team", "flow-member-email"],
        ["event-team-links", expo ? "flow-team" : "studio-team"],
      ]) {
        await open(12, "upcoming-overview", "&states", "en");
        if (action.startsWith("event-check")) await tap("event-review");
        const checkPosition = expo && action.startsWith("event-check");
        const checkReturn = expo && action === "event-check-offline";
        if (checkPosition) {
          await evaluate(el("flow-management") + ".scrollTop = 230");
          await until(el("flow-management") + ".scrollTop === 230");
        }
        const before = checkReturn && await snapshot();
        await tap(action);
        await until(el(target), 25000);
        if (!expo) assert.ok(await evaluate("location.search.includes('" + ref(12) + "')"));
        if (action.startsWith("event-check")) {
          if (checkReturn) await evaluate("window.holdCancellation = true");
          if (action === "event-check-wardrobe") await evaluate("window.cloakroomConfigured = true");
          if (action === "event-check-team") await tap(expo ? "flow-shortcut-summary" : "studio-shortcut-summary");
          else if (expo) await tap("flow-back");
          else await evaluate("document.querySelector('[aria-label=Back]').click()");
          await until(el("upcoming-overview"), 15000);
          assert.match(await evaluate("document.body.innerText"), /Sunrise 2/);
          if (checkPosition) {
            assert.equal(await evaluate(el("flow-management") + ".scrollTop"), 230, action + " scroll");
            assert.ok(await evaluate("Boolean(" + el("event-check-offline") + ")"), action + " checklist still expanded");
          }
          if (checkReturn) {
            await until("typeof window.releaseCancellation === 'function'");
            assert.deepEqual(await snapshot(), before, "Preserve the expanded checklist during revalidation");
            assert.equal(await evaluate(el("studio-mEdit") + ".getAttribute('aria-disabled')"), "true");
            await evaluate("window.holdCancellation = false; window.releaseCancellation(); true");
            await until(el("studio-mEdit") + ".getAttribute('aria-disabled') !== 'true'");
            assert.deepEqual(await snapshot(), before, "Keep the same position after returning from offline access");
          }
          if (action === "event-check-wardrobe") {
            await until("document.body.innerText.includes('3 of 5 ready')");
            assert.match(await evaluate("document.body.innerText"), /34 places/);
          }
        }
        console.log(client, action, target);
      }
      for (const [action, target] of [
        ["event-action-details", expo ? "flow-summary-overview" : "studio-edition-sheet"],
        ["event-primary-finance", (expo ? "flow-revenue-" : "studio-sale-") + ref(51)],
        ["event-primary-duplicate", expo ? "flow-input-name" : "studio-editor-details"],
        ["event-action-wardrobe", expo ? "flow-inventory-unclaimed" : "studio-inventory-unclaimed"],
      ]) {
        await open(51, "completed-overview", "&states", "en");
        await tap(action);
        await until(el(target), 25000);
        assert.match(await evaluate("document.body.innerText"), /last night/i);
        console.log(client, action, target);
      }
      continue;
    }
    if (process.argv.includes("--lifecycle")) {
      await call("Emulation.setDeviceMetricsOverride", { width:390, height:844, mobile:true, deviceScaleFactor:1 });
      const choose = async n => {
        await tap(expo ? "flow-mobile-event" : "studio-mobile-event");
        const id = "00000000-0000-4000-8000-0000000000" + n;
        if (expo) await tap("flow-mobile-event-option-" + id);
        else {
          const option = "document.querySelector('[data-value=\"" + id + "\"]')";
          await until(option);
          await evaluate(option + ".click()");
        }
      };
      await open(10, "live-overview", "&states&hold", "en");
      await choose(12);
      await until("window.releaseOverview");
      assert.ok(!await evaluate(el("live-overview")));
      assert.doesNotMatch(await evaluate("document.body.innerText"), /Not open yet|1260|1,260/);
      await choose(10);
      await until(el("live-bars"));
      await evaluate("window.releaseOverview()");
      await delay(400);
      assert.ok(!await evaluate(el("event-review")));
      await until(el("live-bars"));
      console.log(client, "Live → Upcoming → Live during a slow response");
      await open(12, "upcoming-overview", "&states&transition", "en");
      await until(el("live-overview"), 12000);
      await until(el("event-primary-scanner"));
      await until(el("completed-overview"), 12000);
      assert.ok(!await evaluate(el("event-primary-scanner")));
      assert.ok(!await evaluate(el("live-invite-new")));
      assert.ok(!await evaluate(el("event-review")));
      assert.ok(!await evaluate(dock));
      await until(el("event-attendance"));
      await until("window.phaseRequests >= 3");
      await visibility(true);
      await delay(200);
      await evaluate("window.lateScan = true");
      await visibility(false);
      await until(el("event-attendance") + ".innerText.includes('1 entry')", 8000);
      assert.ok(!await evaluate(el("live-bars")));
      console.log(client, "Upcoming → Live → Completed, then reconcile a late scan on resume");
      await open(51, "event-primary-finance", "&states&cancelled", "en");
      assert.ok(!await evaluate(el("completed-overview")));
      assert.match(await evaluate("document.body.innerText"), /ancell/);
      await open(12, "upcoming-overview", "&states&restricted", "en");
      assert.ok(!await evaluate(el("studio-mEdit")));
      assert.ok(!await evaluate(el("live-invite-new")));
      await tap("event-review");
      assert.ok(!await evaluate(el("event-check-edit")));
      for (const scenario of ["offlineTest", "foreign"]) {
        await call("Page.navigate", { url: base + "/studio/event?states&qaLang=en&qaRole=organizer&eventId=00000000-0000-4000-8000-000000000051&" + scenario });
        await until(scenario === "foreign" ? (expo ? el("flow-edition-denied") : "document.querySelector('[role=alert]')") :
          "document.body.innerText.toLowerCase().includes('load') && document.body.innerText.includes('Last night')", 24000);
        assert.ok(!await evaluate(el("completed-overview")));
        assert.doesNotMatch(await evaluate("document.body.innerText"), /No entries recorded/);
      }
      console.log(client, "cancelled, pending cancellation, error and foreign edition");
      continue;
    }
    if (process.argv.includes("--states")) {
      const overview = async (id, phase, extra = "", width = 402) => {
        await call("Emulation.setDeviceMetricsOverride", { width, height: width === 402 ? 874 : 640, mobile: true, deviceScaleFactor: 1 });
        await open(id, phase + "-overview", "&states" + extra, width === 402 ? "en" : "ro");
        assert.ok(!await evaluate(dock));
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
        if (phase !== "live") {
          for (const key of ["admission-range","admission-hour","live-places","live-history","event-primary-scanner"]) {
            assert.ok(!await evaluate(el(key)), key);
          }
          assert.deepEqual(await evaluate("window.historyRequests"), []);
        }
        await capture("studio-states-" + client + "-" + id + (extra ? "-" + extra.slice(1) : "") + "-" + width);
        return evaluate(el(phase + "-overview") + ".innerText");
      };
      const empty = await overview(12, "upcoming");
      assert.match(empty, /2 of 5 ready/);
      assert.match(empty, /Add teammate/);
      assert.match(empty, /None sent/);
      assert.doesNotMatch(empty, /Attendance|Not open yet|Latest entries/);
      assert.match(await evaluate("getComputedStyle(" + el("studio-mEdit") + ").backgroundColor"), /^rgb\(2[45]\d, 2[45]\d, 2[45]\d\)$/);
      await tap("event-review");
      for (const key of ["edit", "tickets", "team", "wardrobe", "offline"]) await until(el("event-check-" + key));
      await capture("studio-states-" + client + "-review");
      await tap("event-review");
      assert.ok(!await evaluate(el("event-check-edit")));
      const upcoming = await overview(13, "upcoming");
      assert.match(upcoming, /50 places/);
      assert.match(upcoming, /8 of 12 used/);
      assert.match(upcoming, /4 of 5 ready/);
      assert.doesNotMatch(upcoming, /Attendance|occupied/);
      const ended = await overview(51, "completed");
      assert.match(ended, /No entries recorded/);
      assert.match(ended, /Unclaimed items/);
      assert.match(ended, /All orders/);
      assert.match(ended, /View details/);
      assert.doesNotMatch(ended, /Before opening|Waiting for|Access closed|Temporary links/);
      assert.ok(!await evaluate(el("live-invite-new")));
      assert.match(await evaluate("getComputedStyle(" + el("event-primary-duplicate") + ").backgroundColor"), /^rgb\(2[45]\d, 2[45]\d, 2[45]\d\)$/);
      const complete = await overview(51, "completed", "&populated");
      assert.match(complete, /84\s*entries/);
      assert.match(complete, /8 of 12 used/);
      assert.match(complete, /Unclaimed items\s*2/);
      await tap("event-history");
      await until(el(expo ? "scanner-history-screen" : "scanner-history-refresh"));
      await overview(51, "completed", "&populated", 320);
      await overview(12, "upcoming", "", 320);
      await overview(13, "upcoming", "&early");
      await until(el("event-history"));
      await overview(51, "completed");
      await tap("event-action-guests");
      await until(el("guest-batches"));
      await tap("studio-tab-codes");
      await until(el("guest-codes"));
      await overview(51, "completed");
      await tap("event-action-tickets");
      await until(el("event-orders"));
      console.log(client, "upcoming, preparation steps, early history, completed, invitations, codes, orders");
      continue;
    }
    if (process.argv.includes("--chart")) {
      await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
      const reduced = process.argv.includes("--reduce");
      await call("Emulation.setEmulatedMedia", { features: [
        { name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" },
      ] });
      await open(10, "entry-scale", "&chart");
      const slot = index => el("entry-slot-" + index);
      const height = index => slot(index) + ".firstElementChild.getBoundingClientRect().height";
      const label = index => slot(index) + ".getAttribute('aria-label')";
      const advance = async seconds => {
        await evaluate("window.advance(" + seconds + ")");
        await until("window.renderedClock === " + seconds);
      };
      if (expo) await evaluate("window.quarterBars = new Set(" + el("live-bars") + ".children); true");
      await tap("admission-hour");
      if (expo) {
        const reused = await evaluate("[..." + el("live-bars") + ".children].filter(n => window.quarterBars.has(n)).length");
        assert.ok(reused >= 11, "Switching ranges should reuse the animated columns, reused " + reused);
        await evaluate("window.rangeControl = " + el("admission-range") + "; true");
        await tap("flow-shortcut-tickets");
        await until(el("event-orders"));
        assert.ok(!await evaluate(el("admission-range")), "The chart is hidden behind tickets");
        await tap("flow-shortcut-guests");
        await until(selected("flow-shortcut-guests"));
        await tap("flow-shortcut-summary");
        await until(el("admission-range"));
        assert.ok(await evaluate("window.rangeControl === " + el("admission-range")), "Returning reuses the summary");
        assert.ok(await evaluate(selected("admission-hour")), "The selected interval survives a section change");
      }
      for (const second of [12, 27, 42]) {
        if (second > 12) await advance(second);
        await delay(250);
        assert.equal(await evaluate(label(8)), "01:20–01:25 · 3 intrări");
        assert.equal(await evaluate(label(9)), "01:25–01:30 · 5 intrări");
        assert.ok(Math.abs(await evaluate(height(8)) - 33.6) < 1);
        assert.equal(await evaluate(height(9)), 56);
      }
      await advance(295);
      await until(label(11) + ".includes('01:35')");
      await delay(450);
      await tap("entry-slot-9");
      await capture("studio-hour-" + client);
      await advance(300);
      await until(label(8) + ".includes('01:25')");
      await delay(450);
      assert.match(await evaluate(el("entry-detail") + ".innerText"), /01:25–01:30 · 5 intrări/);
      const left = index => slot(index) + ".getBoundingClientRect().left";
      assert.ok(await evaluate(left(9) + " - " + left(8) + " > 20"));
      await tap("admission-quarter");
      await advance(600);
      const scale = el("entry-scale") + ".innerText";
      await until(scale + ".endsWith('0–20')");
      await advance(660);
      await until(label(14) + ".includes('01:46')");
      await delay(420);
      assert.match(await evaluate(scale), /0–20/);
      assert.ok(Math.abs(await evaluate(height(4)) - 11.2) < 1);
      // Follow the same DOM node as it moves from slot 4 to slot 3.
      await evaluate(`(() => {
        const node = ${slot(4)};
        window.framesQA = [];
        function sample() {
          window.framesQA.push([node.getBoundingClientRect().x, node.firstElementChild.getBoundingClientRect().height]);
          if (!window.endQA) requestAnimationFrame(sample);
        }
        sample();
      })()`);
      await advance(720);
      await until(scale + ".endsWith('0–5')");
      await delay(850);
      assert.ok(Math.abs(await evaluate(height(3)) - 44.8) < 1);
      const frames = await evaluate("window.endQA = true; window.framesQA");
      const leftEdge = frames.at(-1)[0], rightEdge = frames[0][0];
      assert.ok(rightEdge - leftEdge > 15);
      const sliding = frames.filter(([x]) => x > leftEdge + 0.3 && x < rightEdge - 0.3);
      const growing = frames.filter(([,h]) => h > 12 && h < 44);
      assert.ok(sliding.every(([, h]) => h < 12), client + " scaled while sliding " + JSON.stringify(sliding.slice(-5)));
      assert.equal(sliding.length > 0, !reduced, client + " slide frames");
      assert.equal(growing.length > 0, !reduced, client + " resize frames");
      console.log(client, { reduced, slideFrames: sliding.length, resizeFrames: growing.length });
      await advance(735);
      await until(label(14) + ".includes('1 intrare')");
      await delay(300);
      assert.ok(Math.abs(await evaluate(height(14)) - 11.2) < 1);
      await capture("studio-peak-" + client);
      await tap("entry-slot-14");
      await visibility(true);
      await delay(150);
      await evaluate("window.seconds = 780");
      const target = await evaluate(left(13));
      await visibility(false);
      await until(label(14) + ".includes('01:48')", 4000);
      assert.equal(await evaluate(label(13)), "01:47–01:48 · 1 intrare");
      assert.ok(Math.abs(await evaluate(left(13)) - target) < 1, "resume should not slide");
      assert.doesNotMatch(await evaluate(el("entry-detail") + ".innerText"), /01:47/);
      if (expo) {
        await until(el("event-entry-0"));
        await tap("flow-shortcut-tickets");
        await until(el("event-orders"));
        const reads = await evaluate("window.historyReads");
        await evaluate("window.admitted = 85");
        await advance(840);
        await delay(250);
        assert.equal(await evaluate("window.historyReads"), reads, "Hidden summary should not request history");
        await tap("flow-shortcut-summary");
        await until(el("admission-range"));
        await until(label(14) + ".includes('01:49')");
        await until("window.historyReads > " + reads);
        await until(el("event-entry-0"));
      }
      console.log(client, "3/5 stable, hour boundary, selection tracked, peak held then resized, new entry, resume");
      continue;
    }
    if (process.argv.includes("--layouts")) {
      for (const width of [360, 1024, 1440]) {
        const mobile = width === 360;
        await call("Emulation.setDeviceMetricsOverride", { width, height: 800, mobile, deviceScaleFactor: 1 });
        await call("Emulation.setUserAgentOverride", { userAgent: mobile
          ? "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36"
          : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36" });
        await open(10, "event-primary-wardrobe", "", "en");
        await until("document.body.innerText.includes('" + (mobile ? "Mara P." : "Admission rate") + "')");
        assert.equal(await evaluate("!!" + el("live-overview")), mobile);
        if (mobile) await checkRange();
        assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
        await capture("studio-event-" + client + "-" + width);
        console.log(client, width, "English, mobile-only live summary");
      }
      continue;
    }
    for (const width of [402, 320]) {
      const name = "studio-event-" + client + "-" + width;
      await call("Emulation.setDeviceMetricsOverride", { width, height: width === 402 ? 874 : 640, mobile: true, deviceScaleFactor: 1 });
      await open(10, "event-team-links", width === 320 ? "&full&unknown" : "");
      await until("document.body.innerText.includes('Mara P.')");
      await evaluate("Promise.all(Array.from(document.images, img=>img.decode().catch(()=>null)))");
      await capture(name);
      assert.ok(!await evaluate(dock));
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth"));
      for (const id of expo ? ["flow-mobile-event", "flow-edition-manageEvent"] : ["studio-mobile-event", "studio-edition-manage"]) {
        assert.ok(await evaluate(el(id) + ".getBoundingClientRect().right <= innerWidth"), client + " " + width + " " + id);
      }
      assert.match(await evaluate("getComputedStyle(" + el("event-primary-wardrobe") + ").backgroundColor"), /^rgb\(2[45]\d, 2[45]\d, 2[45]\d\)$/);
      await until(selected("admission-quarter"));
      await checkRange();
      const bars = el("live-bars") + ".querySelectorAll('[data-testid^=entry-slot-]').length";
      assert.equal(await evaluate(bars), 15);
      await tap("entry-slot-14");
      assert.match(await evaluate(el("entry-detail") + ".innerText"), /–acum · 1 intrare/);
      await tap("entry-slot-14");
      const text = await evaluate("document.body.innerText");
      assert.ok(text.indexOf("Alex I.") < text.indexOf("Elena B.") && text.indexOf("Elena B.") < text.indexOf("Mara P."));
      assert.doesNotMatch(text, /Dan C\.|Gate staff/);
      assert.match(text, width === 320 ? /4 membri/ : /3 din 4 online/);
      assert.match(text, width === 320 ? /0 libere/ : /18 libere/);
      assert.equal(await evaluate(el("live-places") + ".children.length"), 50);
      await tap("admission-hour");
      await until(selected("admission-hour"));
      await until(bars + " === 12 && document.body.innerText.includes('48 în 1 oră')");
      await checkRange();
      await tap("admission-quarter");
      await until(selected("admission-quarter"));
      await until(bars + " === 15");
      await evaluate(el("event-action-tickets") + ".scrollIntoView({block:'start',behavior:'instant'})");
      await delay(350);
      await capture(name + "-actions");
      assert.ok(await evaluate(el("event-action-tickets") + ".getBoundingClientRect().bottom <= innerHeight - 8"));
      if (width === 402) {
        await tap("live-history");
        await until(el(expo ? "scanner-history-screen" : "scanner-history-refresh"));
        if (expo) await tap("scanner-history-back");
        else await evaluate("document.querySelector('dialog header button').click()");
        await until(el("live-invite-new"));
        await delay(400);
      }
      await tap("live-invite-new");
      await until(expo ? el("flow-guests-save") : "document.querySelector('dialog [data-testid=studio-guest-create]')");
      await open(10, "live-overview");
      await tap("event-action-guests");
      await until(el("guest-batches"));
      await open(10, "event-action-tickets");
      await tap("event-action-tickets");
      await until(el("event-orders"));
      assert.ok(!await evaluate(dock));
      await tap("order-tab-types");
      await tap("orders-invites");
      await until(el("guest-batches"));
      await tap("studio-tab-codes");
      await until(el("guest-codes"));
      assert.ok(!await evaluate(dock));
      await tap(expo ? "flow-edition-manageEvent" : "studio-edition-manage");
      await until(el("event-more-team"));
      await capture(name + "-more");
      await tap("studio-more-close");
      await until("!" + el("studio-more-close"));
      await until(el("guest-codes"));
      await open(12, "event-action-wardrobe");
      await capture(name + "-upcoming");
      assert.ok(!await evaluate(el("admission-hour")));
      console.log(client, width, "live, chart intervals, cloakroom, orders, invites, codes, more, upcoming");
    }
    await open(10, "event-team-links", "&shortSeries=1");
    await until("document.body.innerText.includes('Graficul pe intervale fixe nu este disponibil.')");
    await checkEntryHeading();
    await capture("studio-entries-unavailable-" + client);
    assert.ok(!await evaluate(el("live-bars")));
    assert.ok(!await evaluate(el("admission-hour")));
    await open(11, "live-overview");
    await until("document.body.innerText.includes('În așteptarea primei intrări')");
    assert.ok(!await evaluate(el("live-bars")));
    assert.match(await evaluate("document.body.innerText"), /Nicio invitație/);
    await open(10, "live-overview", "&quiet&restricted");
    await until(el("event-entry-0"));
    const quiet = await evaluate("document.body.innerText");
    assert.match(quiet, /Nicio intrare în interval/);
    assert.doesNotMatch(quiet, /Alex I\.|Gate staff/);
    assert.ok(!await evaluate(el("live-invite-new")));
    assert.ok(!await evaluate(el("studio-mEdit")));
    console.log(client, "legacy API, empty, quiet, restricted registry");
    await open(10, "live-overview", "&delay");
    await until("window.releaseRegistry");
    await tap(expo ? "flow-mobile-event" : "studio-mobile-event");
    const second = "00000000-0000-4000-8000-000000000011";
    if (expo) await tap("flow-mobile-event-option-" + second);
    else {
      const option = "document.querySelector('[data-value=\"" + second + "\"]')";
      await until(option);
      await evaluate(option + ".click()");
    }
    await until("document.body.innerText.includes('În așteptarea primei intrări')");
    await evaluate("window.releaseRegistry()");
    await delay(500);
    assert.doesNotMatch(await evaluate("document.body.innerText"), /Alex I\.|Mara P\./);
    assert.ok(!await evaluate(dock));
    console.log(client, "event picker changed during a pending registry request");
    await open(10, "live-overview");
    await evaluate("window.admitted=85");
    await until(el("live-overview") + ".innerText.includes('85 / 138')", 24000);
    console.log(client, "live count refreshed");
    await call("Page.navigate", { url: base + (expo ? "/dashboard/flow" : "/studio") });
    await until(dock, 45000);
    if (expo) await tap("flow-featured");
    else {
      const link = "document.querySelector('[data-testid=studio-live] a[href^=\"/studio/event?\"]')";
      await until(link);
      await evaluate(link + ".click()");
    }
    await until(el("event-team-links"), 20000);
    assert.ok(!await evaluate(dock));
    await tap(expo ? "flow-back" : "studio-event-back");
    await until(el(expo ? "flow-home-live" : "studio-live"));
    await until(dock);
    console.log(client, "Home → event → Back");
  }
  assert.deepEqual(errors, []);
}).catch(error => { console.error(error); process.exitCode = 1; });
