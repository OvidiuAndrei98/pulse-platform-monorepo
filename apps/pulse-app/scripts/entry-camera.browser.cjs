// Local Next fixture. The real decoder reads the generated camera stream.
// Pass --load for 100 distinct QRs after the held-code regression.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const QRCode = require("qrcode");
const { PNG } = require(require.resolve("pngjs",{paths:[require.resolve("qrcode")]}));
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");
const root = path.resolve(__dirname, "../../../.dev/ticketing-20261228/entry-web");
const base = "http://127.0.0.1:8085";
const id = "00000000-0000-4000-8000-000000000002";
fs.mkdirSync(root, { recursive: true });

function install(account, id) {
  if (location.origin !== "http://127.0.0.1:8085") return;
  const params = new URLSearchParams(location.search);
  const language = params.get("qaLang") || "en";
  account(language);
  localStorage.setItem("i18nextLng", language);
  const previous = window.fetch;
  const qa = window.gateQA = { opens: 0, calls: [], shown: [], timing: [], reports: 0, accepted: 184 };
  const time = delta => new Date(Date.now() + 3600000 * delta).toISOString();
  const event = { id, title: "After Dark", startTime: time(1), endTime: time(7),
    accessStartsAt: time(-1), accessEndsAt: time(5), locationName: "Poarta A", canManage: true, status: "published",
    organizerId: id.slice(0, -1) + "1", ticketTypes: [{ id: "general", name: "General" }, { id: "vip", name: "VIP" }] };
  const events = [event, { ...event, id: "early", title: "Night Sessions", accessStartsAt: time(1), startTime: time(2) }];
  const scans = ["VIP", "General", "VIP", "General"].map((ticketType, index) => ({
    ticketType, ticketId: String(index), validatedAt: time(-.02 * index), scannedBy: { name: "Poarta A", kind: "access" },
  }));
  const used = new Set();
  window.fetch = async (input, init) => {
    const route = new URL(input instanceof Request ? input.url : input, location.href).pathname.split("/api/v1")[1];
    if (!route) return previous(input, init);
    if (route === "/dashboard/events" || route === "/dashboard/ticket-validation/events") return Response.json(events);
    if (route.endsWith("/operations")) return Response.json({ eventId: id, scans: {
      byType: [{ ticketTypeId: "general", sold: 260, validated: qa.accepted-34 }, { ticketTypeId: "vip", sold: 44, validated: 24 }],
      invitations: { issued: 20, used: 10 }, duplicates: 2, refusals: 1,
    }});
    if (route.endsWith("/scans")) return Response.json({ totalScans: qa.accepted, scans });
    if (route.endsWith("/offline-snapshot")) {
      const request = new URL(input instanceof Request ? input.url : input, location.href);
      if (request.searchParams.get("version") !== "3" || !request.searchParams.get("deviceId")) return Response.json({}, {status: 400});
      qa.downloads = (qa.downloads || 0) + 1;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("a".repeat(64)));
      const hash = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, "0")).join("");
      return Response.json({ formatVersion: 3, deviceId: request.searchParams.get("deviceId"),
        eventId: event.id, snapshotId: "test-snapshot", generatedAt: time(-.01), expiresAt: time(1),
        ticketCount: 1, tickets: [{ ticketId: "fixture", validationHash: hash, ticketType: "VIP",
          kind: "invitation", windows: [{ startsAt: time(-1), endsAt: time(2) }] }] });
    }
    if (route.endsWith("/tickets/stream")) return Response.json({}, { status: 503 });
    if (route.endsWith("/tickets/search")) {
      qa.reports++;
      return Response.json({ totalTickets: 324, totalScanned: qa.accepted, matchedTickets: 4, tickets: scans,
        ticketTypes: event.ticketTypes, gates: [{ id: "gate", name: "Poarta A" }] });
    }
    if (route.endsWith("/quick-access/session")) {
      const { token } = JSON.parse(init?.body ?? await input.clone().text());
      if (!token || location.hash || location.search) return Response.json({}, {status:403});
      qa.sessionRequests = (qa.sessionRequests || 0) + 1;
      return Response.json({
        sessionToken: "temporary-fixture-session", label: "Poarta A", eventTitle: event.title, expiresAt: time(3),
      });
    }
    if (route.endsWith("/validate") || route.endsWith("/validate-code")) {
      const body = JSON.parse(init?.body ?? await input.clone().text());
      if (qa.revoked) return Response.json({}, { status: 403 });
      const value = body.validationHash ?? body.code;
      const replayed = qa.calls.some(call => call.attempt === body.attemptId);
      qa.calls.push({ attempt: body.attemptId, short: !!body.code, at: performance.now() });
      const status = used.has(value) && !replayed ? "already_validated" : "valid";
      if (status === "valid" && !replayed) qa.accepted++;
      used.add(value);
      if (qa.timeout) { qa.timeout = false; throw new Error("Lost response"); }
      return Response.json({ status, replayed, ticketId: value==="a".repeat(64)?"fixture":String(qa.calls.length), ticketType: "VIP",
        validatedAt: time(0), eventTitle: event.title, gateLabel: "Poarta A" });
    }
    return previous(input, init);
  };
  navigator.mediaDevices.getUserMedia = async () => {
    qa.opens++;
    if (params.get("deny")) throw new DOMException("Test", "NotAllowedError");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 720;
    const context = canvas.getContext("2d");
    qa.show = (matrix, second) => {
      context.fillStyle = "#676a70";
      context.fillRect(0, 0, 720, 720);
      const paint = (bits, middle, scale) => {
        if (!bits) return;
        const side = Math.sqrt(bits.length);
        const x = Math.round(middle - side * scale / 2);
        const y = Math.round(317 - side * scale / 2);
        context.fillStyle = "#fff";
        context.fillRect(x - 4 * scale, y - 4 * scale, (side + 8) * scale, (side + 8) * scale);
        context.fillStyle = "#000";
        bits.forEach((value, i) => { if (value) context.fillRect(x + i % side * scale, y + Math.floor(i / side) * scale, scale, scale); });
      };
      paint(matrix, second ? 308 : 360, second ? 2 : 5);
      paint(second, 412, 2);
      qa.painted = performance.now();
    };
    qa.show();
    return canvas.captureStream(12);
  };
  new MutationObserver(() => {
    const node = document.querySelector('[data-testid="scanner-result"]');
    if (!node || qa.current === node) return;
    qa.current = node;
    qa.shown.push(performance.now());
  }).observe(document, { subtree: true, childList: true });
}

function qr(number) {
  return JSON.stringify([...QRCode.create(String(number).padStart(64, "0")).modules.data]);
}

withBrowser(async ({ call, evaluate, until, click, input, delay, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + install + ")(" + account + "," + JSON.stringify(id) + ")" });
  const el = key => "document.querySelector('[data-testid=" + key + "]')";
  const shot = async name => {
    await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
    const result = await call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(root, name + ".png"), Buffer.from(result.data, "base64"));
  };
  const visit = async url => {
    await call("Page.navigate", { url: base + url });
    await until(el("studio-entry"), 40000);
  };
  const size = async (width, height) => {
    await call("Emulation.setDeviceMetricsOverride", { width, height, mobile: width < 600, deviceScaleFactor: 1 });
    await delay(450);
  };
  const enter = async value => {
    await click("scanner-manual-toggle");
    await until("document.activeElement===" + el("scanner-code-input"));
    await input("scanner-code-input", value);
    // Capture the settled sheet, after its entrance animation and focus transition.
    await until("!document.getAnimations().some(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)");
    await shot(await evaluate("location.pathname==='/scan'") ? "manual-quick" :
      await evaluate("location.search.includes('deny')") ? "manual-denied" : "manual");
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", windowsVirtualKeyCode: 13 });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  };
  const sequence=async()=>{
    const folder=path.join(root,"sequence");
    fs.mkdirSync(folder,{recursive:true});
    const frames=[];
    await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
    const start=await evaluate("performance.now()");
    const snap=async label=>{
      const state=await evaluate("(()=>{const bounds="+el("studio-scan-line")+".parentElement.getBoundingClientRect();return {ms:performance.now(),top:bounds.top,height:bounds.height,focus:document.activeElement?.tagName,status:"+el("scanner-result")+"?.dataset.status,requests:gateQA.calls.length,opens:gateQA.opens}})()");
      const result=await call("Page.captureScreenshot",{format:"png"});
      const data=Buffer.from(result.data,"base64"),ms=Math.round(state.ms-start);
      const file=String(frames.length+1).padStart(2,"0")+"-"+String(ms).padStart(5,"0")+"ms-"+label+".png";
      fs.writeFileSync(path.join(folder,file),data);
      let lineFraction;
      if(label==="sweep" || label==="reduced"){
        const image=PNG.sync.read(data);
        const rows=[];
        for(let y=Math.round(state.top);y<state.top+state.height;y++){
          let pink=0;
          for(let x=90;x<300;x++){
            const p=(y*image.width+x)*4;
            if(image.data[p]>180 && image.data[p+1]<70 && image.data[p+2]<135)pink++;
          }
          if(pink>175)rows.push(y);
        }
        assert.ok(rows.length>0,"visible scan line pixels");
        lineFraction=(rows[0]-state.top)/state.height;
      }
      frames.push({file,...state,ms,lineFraction});
    };
    const elapsed=async()=>await evaluate("performance.now()")-start;
    do {await snap("sweep");await delay(60);} while(await elapsed()<4600);
    await call("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    await delay(200);
    for(let i=0;i<3;i++){await snap("reduced");await delay(350);}
    await call("Emulation.setEmulatedMedia",{features:[]});
    const spread=kind=>{
      const values=frames.filter(frame=>frame.file.endsWith("-"+kind+".png")).map(frame=>frame.lineFraction);
      return Math.max(...values)-Math.min(...values);
    };
    assert.ok(spread("sweep")>=.8);
    assert.equal(spread("reduced"),0);
    await evaluate("gateQA.show("+qr(405)+","+qr(406)+")");
    await until("document.body.innerText.includes('Show one ticket at a time')",3500);
    assert.equal(await evaluate("gateQA.calls.length"),0);
    await snap("two-codes");
    await evaluate("gateQA.show("+qr(1)+")");
    await until(el("scanner-result") + "?.dataset.status==='valid'");
    await snap("first-valid");
    await evaluate("gateQA.show("+qr(2)+")");
    await snap("second-presented");
    await until("gateQA.calls.length===2 && "+el("scanner-result")+"?.dataset.status==='valid'");
    await snap("second-valid");
    await evaluate("gateQA.show("+qr(1)+")");
    await until(el("scanner-result")+"?.dataset.status==='already_validated'");
    await snap("duplicate");
    await evaluate("gateQA.show()");
    await click("scanner-next");
    await click("scanner-manual-toggle");
    await until("document.activeElement==="+el("scanner-code-input"));
    await input("scanner-code-input","012345678901");
    await delay(250);
    await snap("keyboard-focus");
    await evaluate("history.back()");
    await until("!"+el("scanner-code-input"));
    await delay(300);
    await snap("keyboard-back");
    await click("studio-entry-find");
    await until(el("studio-roster"));
    await delay(320);
    await snap("registry");
    await evaluate("history.back()");
    await until("!"+el("studio-roster"));
    await delay(300);
    await snap("back-camera");
    assert.equal(await evaluate("gateQA.calls.length"),3);
    assert.equal(await evaluate("gateQA.opens"),1);
    const times=await evaluate("({requests:gateQA.calls.map(c=>c.at),shown:gateQA.shown})");
    const summary={method:"Chrome 390x844, synthetic MediaStream, fixture HTTP, browser keyboard focus + history.back(), no physical swipe",sweep:spread("sweep"),reduced:spread("reduced"),frames,
      requestsMs:times.requests.map(ms=>ms-start),feedbackMs:times.shown.map(ms=>ms-start)};
    fs.writeFileSync(path.join(folder,"timings.json"),JSON.stringify(summary,null,2));
    console.log("PASS sequence",frames.length,summary.sweep,summary.reduced,summary.feedbackMs);
  };
  try {
    await visit("/studio/scan?qaRole=organizer&eventId=" + id);
    await until(el("studio-scan-line"));
    if(process.argv.includes("--sequence")){await size(390,844);await sequence();return;}
    const line = el("studio-scan-line");
    await shot("phone");
    for (const [w, h] of [[320,568],[360,800],[375,812],[430,932],[768,1024],[1024,768],[1280,720],[1440,900],[1920,1080]]) {
      await size(w,h);
      await until(el("studio-scan-line"));
      if (w >= 1000) await until("document.body.innerText.includes('150 / 260') && document.body.innerText.includes('184 / 324')");
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight+1"), String(w));
      await shot("camera-" + w);
    }
    await size(390,844);
    await until(el("studio-scan-line"));
    await evaluate("gateQA.show("+qr(405)+","+qr(406)+")");
    await until("document.body.innerText.includes('Show one ticket at a time')",3500);
    assert.equal(await evaluate("gateQA.calls.length"),0);
    await shot("two-codes");

    // Measure a single continuous camera session independently of desktop
    // breakpoint changes that intentionally replace the mobile workspace.
    await evaluate("gateQA.beforeLoad=true");
    await call("Page.reload");
    await until("window.gateQA && !gateQA.beforeLoad && "+el("studio-scan-line"),45000);

    const motion = async () => evaluate("(async()=>{const line=" + line + ", frame=line.parentElement.getBoundingClientRect(), values=[];for(let i=0;i<34;i++){values.push((line.getBoundingClientRect().top-frame.top)/frame.height);await new Promise(r=>setTimeout(r,105))}return Math.max(...values)-Math.min(...values)})()");
    const sweep = await motion();
    assert.ok(sweep >= .8, String(sweep));
    await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    assert.equal(await motion(), 0);
    await call("Emulation.setEmulatedMedia", { features: [] });
    await evaluate("gateQA.show(" + qr(1) + ")");
    await until(el("scanner-result"));
    await shot("valid");
    await delay(10000);
    assert.equal(await evaluate("gateQA.calls.length"), 1);
    const count = process.argv.includes("--load") ? 100 : 3;
    for (let i = 2; i <= count; i++) {
      await evaluate("gateQA.show(" + qr(i) + ")");
      await until("gateQA.shown.length===" + i, 3000);
    }
    const metrics = await evaluate("({calls:gateQA.calls.map(c=>c.at),shown:gateQA.shown,opens:gateQA.opens,reports:gateQA.reports})");
    const times = metrics.calls.slice(2).map((value, i) => value - metrics.shown[i + 1]).sort((a, b) => a - b);
    const responseTimes = metrics.shown.map((value,i) => value - metrics.calls[i]).sort((a,b) => a-b);
    const summary = { count, sweep, opens: metrics.opens, reports: metrics.reports, fixtureRequestToFeedbackMs: {
      p50: responseTimes[Math.floor(count * .5)], p95: responseTimes[Math.floor(count * .95)] }, rearmToRequestMs: {
      p50: times[Math.floor(times.length * .5)], p95: times[Math.floor(times.length * .95)] } };
    console.log(summary);
    fs.writeFileSync(path.join(root, "timing-" + count + ".json"), JSON.stringify({ summary, metrics }, null, 2));
    assert.equal(metrics.opens, 1);
    assert.ok(summary.rearmToRequestMs.p50 < 1500);
    await evaluate("gateQA.show(" + qr(1) + ")");
    await until(el("scanner-result") + "?.dataset.status==='already_validated'");
    await shot("duplicate");
    await evaluate("gateQA.show(" + qr(203) + ")");
    await delay(900);
    assert.equal(await evaluate("gateQA.calls.length"), count + 1);
    await evaluate("gateQA.show()");
    await click("scanner-next");
    await evaluate("gateQA.timeout=true");
    await enter("012345678901");
    await until(el("scanner-retry"));
    await shot("uncertain");
    await click("scanner-retry");
    await until(el("scanner-next"));
    assert.ok(await evaluate("gateQA.calls.at(-1).attempt && gateQA.calls.at(-1).attempt===gateQA.calls.at(-2).attempt && gateQA.calls.at(-1).short"));
    await click("scanner-next");
    await click("studio-entry-find");
    await until(el("studio-roster"));
    await shot("search");
    await click("studio-reg-filter");
    await until(el("studio-reg-apply"));
    await shot("filter");
    await evaluate("history.back()");
    await until("!" + el("studio-reg-apply"));
    assert.ok(await evaluate("!!" + el("studio-roster")));
    await evaluate("history.back()");
    await until("!" + el("studio-roster"));
    assert.equal(await evaluate("gateQA.opens"), 1);
    await call("Page.navigate", { url: base + "/studio/scan?qaRole=organizer&qaLang=ro" });
    await until(el("validation-event-list"));
    await shot("selector");
    await click("validation-event-early");
    await until(el("studio-scan-line"));
    await delay(700);
    await evaluate("gateQA.show(" + qr(123) + ")");
    await until(el("scanner-result") + "?.dataset.status==='test_only'");
    assert.equal(await evaluate("gateQA.calls.length"), 0);
    await shot("test-mode");
    await visit("/scan#token=synthetic-staff-fixture");
    await until(el("studio-scan-line"));
    assert.equal(await evaluate("location.hash + location.search"), "");
    assert.equal(await evaluate("gateQA.sessionRequests"), 1);
    assert.ok(await evaluate("!JSON.stringify([history.state,localStorage,sessionStorage]).includes('synthetic-staff-fixture')"));
    await shot("temporary-staff");
    await visit("/scan?token=synthetic-fixture&qaLang=ro");
    await until(el("studio-scan-line"));
    assert.equal(await evaluate("gateQA.sessionRequests"), 1);
    assert.equal(await evaluate("location.search"), "");
    assert.equal(await evaluate("!!" + el("studio-entry-find")), false);
    await shot("temporary");
    await enter("012345678901");
    await until(el("scanner-next"));
    assert.ok(await evaluate("gateQA.calls[0].short"));
    await click("scanner-next");
    await evaluate("gateQA.revoked=true");
    await enter("012345678901");
    await until("!" + el("studio-entry"));
    assert.equal(await evaluate("sessionStorage.getItem('pulse_scanner_session')"), null);
    await visit("/dashboard/ticket-validation?qaRole=organizer&eventId=" + id + "&deny=1");
    await until(el("studio-camera") + ".querySelector('[role=alert]')");
    await shot("denied");
    await enter("012345678901");
    await until(el("scanner-next"));
    assert.equal(await evaluate("gateQA.opens"), 1);
    await call("Page.navigate", { url: base + "/studio/scan?qaRole=organizer&eventId=" + id + "&action=offline" });
    await until(el("studio-prepare"));
    await delay(800);
    assert.equal(await evaluate("gateQA.downloads || 0"), 0);
    await shot("offline-prepare");
    await click("studio-prepare");
    await until(el("studio-offline") + ".dataset.ready==='true'");
    assert.equal(await evaluate("gateQA.downloads"), 1);
    await shot("offline-ready");
    const scanUrl="/studio/scan?qaRole=organizer&eventId=" + id;
    await visit(scanUrl);
    await until(el("studio-scan-line"));
    await delay(800);
    const known=qr("a".repeat(64));
    await evaluate("gateQA.timeout=true;gateQA.show("+known+")");
    await until(el("scanner-retry"));
    const lost=await evaluate("gateQA.calls[0].attempt");
    await evaluate("gateQA.prior=true;window.dispatchEvent(new Event('offline'))");
    await until(el("scanner-retry")+".disabled");
    await call("Page.reload");
    await until("window.gateQA && !gateQA.prior && "+el("studio-scan-line"),45000);
    await delay(500);
    await evaluate("window.dispatchEvent(new Event('offline'));gateQA.show("+known+")");
    await until(el("scanner-result")+"?.dataset.status==='recheck'");
    assert.equal(await evaluate("gateQA.calls.length"),0);
    await shot("offline-recheck");
    await evaluate("gateQA.show()");
    await visit(scanUrl+"&recovery=1");
    await until("location.search.includes('recovery') && "+el("studio-scan-line"));
    await delay(800);
    await evaluate("gateQA.show("+qr(234)+")");
    await until(el("scanner-result")+"?.dataset.status==='recheck'");
    assert.equal(await evaluate("gateQA.calls.length"),0);
    await evaluate("gateQA.show("+known+")");
    await click("scanner-next");
    await until(el("scanner-result")+"?.dataset.status==='valid'");
    assert.equal(await evaluate("gateQA.calls[0].attempt"),lost);
    await evaluate("window.dispatchEvent(new Event('offline'))");
    await click("scanner-next");
    await until(el("scanner-result")+"?.dataset.status==='offline_unknown'");
    assert.equal(await evaluate("gateQA.calls.length"),1);
    console.log("PASS lost response, offline after reload, candidate mismatch, recovery and local retirement");
    assert.deepEqual(errors.map(text => text.slice(0, 160)), []);
    console.log("Next scanner and temporary access passed");
  } catch (error) {
    await shot("issue");
    throw error;
  }
}).catch(error => { console.error(error.message.slice(0, 1000)); process.exitCode = 1; });
