// Exercise the real Studio screens in both clients with the same synthetic catalogue.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

withBrowser(async ({ call, evaluate, until, delay, capture, errors }) => {
  const failures = [];
  const id = "00000000-0000-4000-8000-000000000010";
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source:
    "localStorage.setItem('pulse_token','studio-browser-test'); localStorage.setItem('i18nextLng','ro'); (" +
    install.toString() + ")({count:location.search.includes('singleUpcoming')?2:12,capacity:50,finance:true,language:'ro',poster:'/party-event.webp',upcomingOnly:location.search.includes('upcomingOnly')})" });
  const visible = selector => "Array.from(document.querySelectorAll(" + JSON.stringify(selector) + ")).find(n=>n.offsetWidth)";
  const test = key => visible('[data-testid="' + key + '"]');
  const tap = async node => {
    await until(node);
    await evaluate(node + ".click()");
    await delay(460);
  };
  for (const native of [false, true]) {
    const name = native ? "expo" : "next";
    const base = native ? "http://127.0.0.1:8083/dashboard/flow" : "http://127.0.0.1:8085/studio";
    const nav = target => test((native ? "flow-tab-" : "studio-nav-") + target);
    const viewport = async width => {
      await call("Emulation.setDeviceMetricsOverride", { width, height: 900, mobile: false, deviceScaleFactor: 1 });
      await delay(350);
    };
    const check = (pass, label) => { if (!pass) failures.push(name + " " + label); };
    const checkRow = async (row, page, width) => {
      const bounds = await evaluate(`{ const row=${row}; row.scrollIntoView({block:'center'});
        const r=row.getBoundingClientRect(), p=row.parentElement.getBoundingClientRect();
        ({left:p.left, right:p.right, y:r.top+r.height/2, inset:[r.left-p.left,p.right-r.right]}); }`);
      check(bounds.inset.every(n=>Math.abs(n)<1), page+" "+width+" insets "+bounds.inset);
      for (const x of [bounds.left + 2, (bounds.left + bounds.right) / 2, bounds.right - 2]) {
        await call("Input.dispatchMouseEvent", { type:"mouseMoved", x, y:bounds.y });
        await delay(150);
        check(await evaluate(`{ const row=${row}; row.contains(document.elementFromPoint(${x},${bounds.y})) &&
          getComputedStyle(row).backgroundColor !== "rgba(0, 0, 0, 0)" }`), page+" hover "+width+" "+x);
      }
      await capture("wide-" + name + "-" + page + "-" + width);
      await call("Input.dispatchMouseEvent", { type:"mouseMoved", x:1, y:1 });
      await until("getComputedStyle("+row+").backgroundColor === 'rgba(0, 0, 0, 0)'", 1500);
    };
    await viewport(1440);
    await call("Page.navigate", { url: base });
    await until(nav("events"), 50000);
    await delay(950);
    await capture("wide-" + name + "-overview");
    if (!native) {
      const time = visible('[data-testid="studio-live"] section > a > strong ~ time');
      await until(time);
      check(await evaluate("parseFloat(getComputedStyle(" + time + ").fontSize) <= 16"), "oversized date");
    }
    const homeRows = native ? "[data-testid=flow-home-live] [role=button]" : "[data-testid=studio-live] a";
    for (const width of [1440, 1024]) {
      await viewport(width);
      for (const index of [2, 3, 4]) {
        const row = `[...document.querySelectorAll('${homeRows}')].find(n=>n.offsetWidth && n.innerText.includes('Sunrise ${index}'))`;
        await until(row);
        await checkRow(row, "home-" + index, width);
      }
    }
    const upcomingRows = native ? "[data-testid=flow-home-upcoming] [role=button]" : "[data-testid=studio-upcoming] a";
    for (const single of [false, true]) {
      await call("Page.navigate", { url: base + "?upcomingOnly" + (single ? "&singleUpcoming" : "") });
      const upcoming = `[...document.querySelectorAll('${upcomingRows}')].find(n=>n.offsetWidth && n.innerText.includes('Sunrise ${single ? 1 : 2}'))`;
      await until(upcoming);
      await checkRow(upcoming, single ? "single" : "upcoming", 1024);
      if (native) {
        const clearance = await evaluate(`{
          const note = [...document.querySelectorAll('[data-testid=flow-home-upcoming] *')].find(el =>
            el.children.length === 0 && el.textContent.includes('Scanarea devine'));
          ${upcoming}.getBoundingClientRect().top - note.getBoundingClientRect().bottom
        }`);
        check(clearance >= 16, "Upcoming event overlaps preparation by " + (-clearance) + "px");
      }
    }
    if (process.argv.includes("--overview")) continue;
    await call("Page.navigate", { url: base });
    await until(nav("events"));
    await viewport(1440);
    await tap(nav("invoicing"));
    await until(test(native ? "flow-invoicing" : "studio-invoicing"));
    check(await evaluate(nav("invoicing") + (native ? ".getAttribute('aria-selected')==='true'" : ".getAttribute('aria-current')==='page'")), "invoicing selected");
    await capture("wide-"+name+"-invoicing");
    for (const [page, row] of [
      ["studio", test((native ? "flow" : "studio") + "-profile-agreement")],
      ["finance", native ? test("flow-revenue-"+id) : visible('[data-type="sales"] > button')],
      ["promotions", test(native ? "flow-adv-campaign" : "studio-campaign")],
      ["events", test((native ? "flow-event-row-" : "poster-") + id.slice(0,-1) + "2")],
    ]) {
      await tap(nav(page));
      await until(row);
      if (page === "finance") {
        const search = test(native ? "studio-search" : "finance-search");
        await evaluate(search+".focus()");
        await delay(150);
        await capture("wide-"+name+"-focus");
        const focus = await evaluate(`{const input=${search};const s=getComputedStyle(input), p=getComputedStyle(input.parentElement);
          ({outline:s.outline,outer:p.outline,visible:s.outlineStyle!=='none'&&s.outlineWidth!=='0px'&&s.outlineColor!=='rgba(0, 0, 0, 0)'})}`);
        check(!focus.visible, "inner focus rectangle "+focus.outline);
        check(focus.outer.includes("solid 2px"), "missing focus on the search capsule");
        await tap(test(native ? "studio-filters" : "finance-filters"));
        const panel = test(native ? "studio-filter-popover" : "finance-filters-panel");
        await until(panel);
        const scrolls = await evaluate("[..."+panel+".querySelectorAll('*')].filter(n=>n.scrollHeight>n.clientHeight+1 && /auto|scroll/.test(getComputedStyle(n).overflowY)).length");
        check(scrolls <= 1, "nested scrolls "+scrolls);
        await capture("wide-"+name+"-filters");
        await tap(test(native ? "studio-select-eventId" : "finance-select-eventId"));
        await capture("wide-"+name+"-options");
        await tap(test((native ? "studio" : "finance")+"-choice-eventId-"+id));
        await tap(test(native ? "studio-apply-filters" : "finance-apply"));
      }
      for (const width of [1440, 1024]) {
        await viewport(width);
        await checkRow(row, page, width);
      }
    }
    await viewport(1440);
    await tap(test((native ? "flow-event-row-" : "poster-") + id));
    const edit = native ? "[...document.querySelectorAll('[role=button]')].find(n=>n.offsetWidth && /Editeaz|Edit event/.test(n.innerText))" : test("studio-mEdit");
    await tap(edit);
    const editor = test(native ? "flow-editor" : "studio-editor");
    await until(editor);
    await delay(400);
    await capture("wide-" + name + "-editor");
    const posters = await evaluate(`[...${editor}.querySelectorAll('img')].filter(n=>n.getBoundingClientRect().width>100).length`);
    check(posters === 1, "visible editor covers "+posters);
    await tap(test(native ? "flow-edit-0" : "studio-edit-details"));
    for (const key of ["date","lineup","tickets","details"]) {
      const link = test(native ? "flow-edit-link-"+(key==="tickets"?"ticketsAccess":key) : "studio-edit-"+key);
      await tap(link);
      if (!native) await until(test("studio-editor-"+key));
      check(await evaluate(link+(native?".getAttribute('aria-pressed')==='true'":".getAttribute('aria-current')==='page'")),key+" selected");
    }
    await capture("wide-"+name+"-editing");
    console.log("checking", name, failures);
    await tap(native ? test("flow-back") : visible('[data-testid="studio-editor-details"] > aside > button'));
    await until(test(native ? "flow-edit-0" : "studio-edit-details"));
    console.log(name, failures);
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(errors, []);
}).catch(error => { console.error(String(error).slice(0,1200)); process.exitCode = 1; });
