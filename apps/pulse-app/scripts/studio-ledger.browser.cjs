// Real Studio routes, synthetic finance and campaign responses. No external provider calls.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const mock = require("./studio-account-fixture.cjs");

function fixture(seed, language) {
  seed(language);
  localStorage.setItem("i18nextLng",language);
  sessionStorage.stripeScenario = "active";
  const original = window.fetch;
  const id = n => "00000000-0000-4000-8000-" + (100000000000 + n);
  const iso = add => new Date(Date.now() + add * 86400000).toISOString();
  const events = ["Factory", "Room 3", "Purple night", "The Club", "Friday Night", "Spottr QA", "Nocturne", "Saturday"].map((title, i) => ({
    id: id(i), title, startTime:iso(i + 2), endTime:iso(i + 3), city:"București", status:"published", locationName:"Club QA",
    organizerId:"00000000-0000-4000-8000-000000000001", ticketTypes:[], bannerUrl: "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><rect width="300" height="180" fill="hsl(' +
      (i*45 + 265) + ',55%,27%)"/><path d="M0 130L90 70L170 100L300 20V180H0" fill="#14141b"/></svg>'),
  }));
  window.qaCalls = {};
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1/")[1];
    if (route) window.qaCalls[route] = (window.qaCalls[route] || 0) + 1;
    if (route === "dashboard/events") return Response.json(events);
    if (route === "dashboard/finance") return Response.json(events.map((e, i) => ({
      eventId:e.id, eventTitle:e.title, startTime:e.startTime, ticketsSold:100-i, platformFeeBani: i === 6 ? null : 15000,
      grossCollectedBani:500000-i*1600, refundedBani:0, refundsNeedingAttention:0,
    })));
    if (route === "dashboard/promotions") return Response.json(events.slice(0,5).map((e,i) => ({
      id:id(i+20), eventId:e.id, eventTitle:e.title, startsAt:iso(i*2-1), endsAt:iso(i*2+6), placement:i%2?"feed":"home_banner",
      status:["active","scheduled","pending_payment","cancelled","completed"][i], plan:"full_week", amountRon:200, impressionsCount:50, clicksCount:7,
    })));
    const response = await original(input, init);
    if (route !== "dashboard/finance/documents/search" || !response.ok) return response;
    const body = await response.json();
    const items = body.items.map((row,i) => ({...row, orderId:"024" + (7-i), eventTitle:events[i].title})).filter(row =>
      !window.lastDocumentQuery.query || (row.orderId + row.eventTitle + row.number).includes(window.lastDocumentQuery.query));
    return Response.json({...body,items,total:items.length});
  };
}

withBrowser(async ({ call, evaluate, until, click, capture, delay, errors }) => {
  const lang = process.env.SPOTTR_TEST_LANGUAGE === "ro" ? "ro" : "en";
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls:["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:"(" + fixture.toString() + ")(" + mock.toString() + "," + JSON.stringify(lang) + ")" });
  const el = id => "document.querySelector('[data-testid=" + id + "]')";
  // React.Activity keeps inactive routes mounted. Only interact with the current screen.
  const pressVisible = async expression => {
    await until(expression + "?.offsetWidth > 0");
    const point = await evaluate("{const r=" + expression + ".getBoundingClientRect(); ({x:r.left+r.width/2,y:r.top+r.height/2})}");
    for (const type of ["mousePressed","mouseReleased"]) {
      await call("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,...point});
    }
  };
  const navTo = async id => pressVisible("Array.from(document.querySelectorAll('[data-testid="+id+"]')).find(n=>n.offsetWidth)");
  const viewport = async (width,height) => {
    await call("Emulation.setDeviceMetricsOverride",{ width,height,deviceScaleFactor:1,mobile:false });
    await delay(500);
  };
  const pressKey = async (key, windowsVirtualKeyCode) => {
    for (const type of ["keyDown","keyUp"]) await call("Input.dispatchKeyEvent", {type,key,code:key,windowsVirtualKeyCode});
    await delay(250);
  };
  const escape = async () => {
    await pressKey("Escape",27);
    await delay(300);
  };
  for (const native of [false,true]) {
    const name = native ? "expo" : "next";
    if (process.argv[2] && name !== process.argv[2]) continue;
    const nav = native ? "flow-tab-" : "studio-nav-";
    const tab = native ? "flow-finance-" : "studio-finance-";
    const screenshot = async page => {
      await delay(600);
      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth+1"), name + " " + page);
      await capture("ledger-" + name + "-" + page + (lang === "ro" ? "-ro" : ""));
    };
    const tablet = async page => {
      await viewport(768,1024); await screenshot(page + "-768");
      await viewport(1320,766);
    };
    try {
      await viewport(1320,766);
      await evaluate("location.href='http://127.0.0.1:" + (native?"8083":"8085") + "/studio?qaRole=organizer'");
      await delay(800);
      await until(el(nav + "finance"),155000);
      await navTo(nav+ "finance");
      const last = (native?"flow-revenue-":"studio-sale-")+"00000000-0000-4000-8000-100000000007";
      await until(el(last),50000);
      await screenshot("revenue");
      const salesCalls = await evaluate("window.qaCalls['dashboard/finance']");
      const scroller = native ? "(el => { while(el && !['auto','scroll'].includes(getComputedStyle(el).overflowY)) el=el.parentElement; return el||document.scrollingElement; })("+el(last)+")" : "document.scrollingElement";
      await evaluate(el(last) + ".scrollIntoView({block:'center'})");
      await delay(100);
      const offset = await evaluate(scroller + ".scrollTop");
      await click(last);
      await until(el(native?"dashboard-side-panel":"studio-sales-detail"));
      await escape();
      assert.equal(await evaluate("!!" + el(native?"dashboard-side-panel":"studio-sales-detail")),false);
      assert.ok(Math.abs((await evaluate(scroller + ".scrollTop")) - offset) <= 1, "preserve sales offset");
      console.log("PASS",name,"all sales, event detail, Escape, scroll offset",offset);
      await click(tab+"invoices");
      const doc = (native?"flow-document-":"finance-document-")+"00000000-0000-4000-8000-000000000010";
      await until(el(doc));
      await screenshot("invoices");
      await tablet("invoices");
      console.log("PASS",name,"invoices");
      for (const type of ["buyer","commission","promotion","all"]) {
        await click(tab + type);
        await until("window.lastDocumentQuery.collection === "+(type==="all"?"undefined":JSON.stringify(type)));
      }
      await until(el(doc));
      await delay(400);
      const search = native ? el("flow-documents") + ".querySelector('[data-testid=studio-search]')" : el("finance-search");
      await pressVisible(search);
      await until("document.activeElement === " + search);
      await call("Input.insertText", {text:"0247"});
      await delay(800);
      await until("window.lastDocumentQuery.query === '0247' && !!"+el(doc));
      await click(doc);
      const detail = el(native?"dashboard-side-panel":"finance-document-detail");
      await until(detail+"?.innerText.includes('QA 1000')");
      await screenshot("document");
      await escape();
      await until("!"+detail);
      assert.equal(await evaluate(search+".value"),"0247");
      await click(tab+"refunds");
      await until(el(tab+"invoicing")+" && "+el(tab+"purchases"));
      await screenshot("payments");
      await click(tab+"stripe");
      await until(el("stripe-open"),20000);
      await screenshot("stripe");
      await click(tab+"revenue");
      await until(el(last));
      console.log("PASS",name,"all collections, query, invoice detail, payments, Stripe, revenue",salesCalls,await evaluate("window.qaCalls"));
      assert.equal(await evaluate("window.qaCalls['dashboard/finance']"), salesCalls, "no reload on tab change");
      for (const [w,h] of [[1280,720],[1440,900],[1920,1080],[1024,832],[768,1024]]) {
        await viewport(w,h); await screenshot("revenue-"+w);
      }
      await viewport(1320,766);
      await navTo(nav+"promotions");
      await navTo(native ? "flow-adv-all" : "studio-all-campaigns");
      await until(el(native?"flow-campaign-feature":"studio-campaign-feature"),20000);
      await screenshot("promotions");
      await tablet("promotions");
      const campaignStatus = native ? "flow-campaign-status" : "studio-campaign-status";
      const campaignCount = "[...document.querySelectorAll('[data-testid=" + (native?"flow-adv-campaign":"studio-campaign") + "]')].filter(n => n.offsetWidth).length";
      for (const [key,code,count] of [["End",35,1],["Home",36,5]]) {
        await click(campaignStatus);
        await until("document.querySelector('[role=listbox] [role=option]')");
        await pressKey(key,code);
        await pressKey("Enter",13);
        await until(campaignCount+"==="+count);
      }
      console.log("PASS",name,"campaign status via keyboard");
      const campaignRow = native ? "flow-adv-campaign" : "studio-campaign";
      for (const [title, pending] of [["Friday Night", false], ["Purple night", true]]) {
        const row = "[...document.querySelectorAll('[data-testid=" + campaignRow + "]')].find(e=>e.offsetWidth&&e.innerText.includes('" + title + "'))";
        await until(row);
        await evaluate(row + ".click()");
        const detail = el("studio-campaign-detail");
        await until("location.search.includes('receipt=') && " + detail + "?.offsetWidth>0", 30000);
        const receipt = await evaluate(detail + ".innerText");
        assert.ok(receipt.includes(title) && receipt.includes("200"));
        assert.equal(receipt.includes("CTR"), !pending);
        await screenshot(pending ? "payment-pending" : "campaign-detail");
        await click("studio-campaign-back");
        await until("!location.search.includes('receipt=') && " + row + "?.offsetWidth>0");
      }
      console.log("PASS",name,"completed and pending receipts, return to campaigns");
      await navTo(native?"flow-adv-action":"studio-adv-action");
      await until(el(native?"flow-adv-picker":"studio-promotion-back"),20000);
      await navTo(nav+"studio");
      await until(el(native?"flow-profile-agreement":"studio-profile-agreement"),20000);
      await screenshot("settings");
      await tablet("settings");
      await click(native?"flow-profile-agreement":"studio-profile-agreement");
      await until(el("organizer-agreement"),20000);
      await screenshot("agreement");
      await escape();
      await until("!"+el("organizer-agreement"));
      console.log("PASS",name,"promotions, new promotion, settings agreement, Escape");
    } catch (error) {
      console.error(name,error.message,await evaluate("location.href+' '+document.body?.innerText.slice(0,450)"),errors.slice(0,2));
      await capture("ledger-"+name+"-failed");
      process.exitCode = 1;
    }
  }
  assert.deepEqual(errors,[]);
}).catch(error=>{console.error(error);process.exitCode=1;});
