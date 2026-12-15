// Next on 8085 or Expo Web on 8083. No real accounts, payments or exports.
const assert = require("node:assert/strict");
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");
const { install } = require("../../spottr-native/tests/studio-fixture.cjs");

function installOrders() {
  const request = window.fetch;
  const types = ["Acces general", "VIP", "Early Bird"].map((name, i) => ({
    name,
    id: "00000000-0000-4000-8000-00000000007" + i,
    capacity: [250, 70, 80][i],
    priceRon: [50, 80, 35][i],
    ticketsSold: [200, 40, 80][i],
    startSales: "2025-01-01T10:00:00Z",
    endSales: "2030-01-01T10:00:00Z",
  }));
  const decorate = (event) => ({ ...event, ticketTypes: types });
  window.queries = [];
  window.refundMethods = [];
  window.refundBody = null;
  window.opsReads = 0;
  window.csv = "";
  const download = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download.endsWith(".csv")) {
      request(this.href)
        .then((response) => response.text())
        .then((text) => {
          window.csv = text;
        });
      return;
    }
    download.call(this);
  };
  window.fetch = async (input, options = {}) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    if (path.endsWith("/refund")) {
      window.refundMethods.push(options.method || "GET");
      if (options.method === "POST") {
        window.refundBody = JSON.parse(options.body);
        window.refundedId = path.split("/").at(-2);
      }
      const submitted = !!window.refundBody;
      return Response.json({
        orderId: path.split("/").at(-2),
        eventTitle: "After Dark",
        tickets: 2,
        eligible: !submitted,
        revision: "qa",
        grossBani: 10500,
        feeBani: 500,
        refundedBani: 0,
        customerReturnedBani: submitted ? 10000 : 0,
        targetBani: 0,
        returnedBani: 0,
        refundBani: 10000,
        refundKind: "buyer",
        responsibility: "organizer",
        source: "studio",
        reason: "",
        customerStatus: submitted ? "succeeded" : "none",
        feeStatus: "none",
        history: [],
      });
    }
    if (path.endsWith("/finance/payments/search")) {
      const q = JSON.parse(options.body);
      window.queries.push(q);
      const names = [
        "Roxana Marin",
        "Vlad Cojocaru",
        "Ilinca Damian",
        "Matei Pop",
        "Paul Ene",
        "Mara Simi",
        "Ioana Stan",
        "Andrei Popa",
        "Dana Popescu",
        "Olivia Stan",
        "Andrei Damian",
        "Cristina Popa",
      ];
      const list = names
        .map((buyerName, i) => {
          const type = types[[0, 1, 0, 0, 0, 1, 0, 2][i] ?? 0];
          const quantity = [2, 1, 1, 3, 2, 1, 1, 1][i] ?? 2;
          const orderId = "bf31e7a" + i.toString(16) + "-0000-4000-8000-000000000001";
          const ticketValueBani = quantity * type.priceRon * 100;
          return {
            buyerName,
            orderId,
            eventId: q.eventId,
            eventTitle: "After Dark",
            purchasedAt: "2026-12-14T20:48:00Z",
            updatedAt: "2026-12-14T20:48:00Z",
            ticketCount: quantity,
            ticketValueBani,
            customerTotalBani: ticketValueBani + 500,
            platformFeeBani: 500,
            refundedAmountBani: i === 6 ? 5000 : 0,
            status: i === 6 || orderId === window.refundedId ? "refunded" : "paid",
            stripeRefundStatus: i === 6 ? "succeeded" : "none",
            lines: [
              {
                ticketTypeId: type.id,
                name: type.name,
                quantity,
                unitPriceRon: type.priceRon,
                validations: Array.from({ length: quantity }, (_, j) => (i === 2 || i === 3) && !j),
              },
            ],
          };
        })
        .filter(
          (o) =>
            (!q.ticketTypeId || q.ticketTypeId === o.lines[0].ticketTypeId) &&
            (!q.state || q.state === o.status) &&
            (!q.query || o.buyerName.includes(q.query)),
        );
      const start = Number(q.cursor ?? 0);
      return Response.json({
        total: q.cursor ? undefined : list.length,
        items: q.countOnly ? [] : list.slice(start, start + q.limit),
        nextCursor: start + q.limit < list.length ? String(start + q.limit) : undefined,
      });
    }
    const result = await request(input, options);
    if (path.endsWith("/operations")) {
      window.opsReads++;
      const data = await result.json();
      return Response.json({
        ...data,
        totalRevenueBani: window.refundBody ? 1590000 : 1600000,
        totalTicketsSold: 320,
        scans: {
          ...data.scans,
          invitations: { issued: 30, used: 18 },
          byType: types.map((t, i) => ({ ticketTypeId: t.id, sold: t.ticketsSold, validated: [84, 9, 41][i] })),
        },
      });
    }
    if (path.endsWith("/dashboard/events")) return Response.json((await result.json()).map(decorate));
    if (path.endsWith("/dashboard/events/00000000-0000-4000-8000-000000000010"))
      return Response.json(decorate(await result.json()));
    return result;
  };
}

async function check(client, port) {
  await withBrowser(async ({ call, evaluate, until, capture, delay }) => {
    await call("Network.enable");
    await call("Network.setBlockedURLs", { urls: ["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"] });
    await call("Page.addScriptToEvaluateOnNewDocument", {
      source: `
      (${account.toString()})("ro");
      localStorage.setItem("i18nextLng","ro");
      (${install.toString()})({count:2, ticketSales:true, capacity:50, language:"ro"});
      (${installOrders.toString()})();
    `,
    });
    const el = (id) => 'document.querySelector("[data-testid=' + id + ']")';
    const tap = async (id) => {
      await until(el(id), 5000);
      await evaluate(el(id) + ".click()");
      await delay(240);
    };
    const size = (width, height) =>
      call("Emulation.setDeviceMetricsOverride", { width, height, mobile: false, deviceScaleFactor: 1 });
    const url =
      "http://127.0.0.1:" +
      port +
      "/studio/event?eventId=00000000-0000-4000-8000-000000000010&section=tickets&qaRole=organizer&qaLang=ro";
    await size(1440, 960);
    await call("Page.navigate", { url });
    try {
      await until(el("order-row"), 60000);
      for (const [width, height] of [
        [1440, 960],
        [820, 1050],
        [390, 844],
        [320, 760],
      ]) {
        await size(width, height);
        await delay(600);
        await until(el("order-row"), 20000);
        await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
        const shot = async (name) => {
          assert.equal(
            await evaluate(
              "document.documentElement.scrollWidth <= innerWidth && " +
                el("event-orders") +
                ".getBoundingClientRect().right <= innerWidth + 1",
            ),
            true,
            name + " overflow " + width,
          );
          await capture(name + "-" + client + "-" + width);
        };
        assert.equal(await evaluate('document.querySelectorAll("[data-testid=order-row]").length'), 7);
        await shot("orders");
        await tap("order-row");
        await until(el("order-detail"), 3000);
        await shot("receipt");
        await tap("order-tab-types");
        await until(el("order-stock"), 3000);
        await shot("types");
        await tap("order-tab-orders");
      }
      await tap("order-next");
      await until('document.body.innerText.includes("Andrei Popa")', 3000);
      await tap("order-tab-types");
      await tap("orders-by-type");
      await until("window.queries.at(-1)?.ticketTypeId?.endsWith('070')", 5000);
      await tap("order-export");
      await until("window.csv.length>0", 5000);
      assert.ok(await evaluate("window.csv.includes('Roxana Marin') && !window.csv.includes('Vlad Cojocaru')"));
      // Eight paid general orders. Refunding the last one removes the second page entirely.
      const prefix = client === "expo" ? "studio" : "order";
      await evaluate(el("event-orders") + ".querySelector('[data-testid=" + prefix + "-filters]').click()");
      if (client === "expo") await tap("studio-select-state");
      await until(el(prefix + "-choice-state-paid"), 5000);
      await delay(350);
      await tap(prefix + "-choice-state-paid");
      await until("window.queries.at(-1)?.countOnly && window.queries.at(-1).state === 'paid'", 5000);
      await until("document.body.innerText.includes('Arată 8 comenzi')", 5000);
      await delay(350);
      await tap(client === "expo" ? "studio-apply-filters" : "order-apply");
      await until("document.body.innerText.includes('din 8 comenzi')", 5000);
      await tap("order-next");
      await until("document.body.innerText.includes('Cristina Popa')", 5000);
      assert.ok(await evaluate("window.queries.at(-1).cursor && window.queries.at(-1).state === 'paid'"));
      await tap("order-row");
      await tap("payment-start-refund");
      await until("window.refundMethods.length > 0", 5000);
      assert.ok(await evaluate("window.refundMethods.every(m=>m==='GET')"));
      await until(el("payment-submit-refund"), 5000);
      const disabled =
        el("payment-submit-refund") +
        ".disabled || " +
        el("payment-submit-refund") +
        ".getAttribute('aria-disabled') === 'true'";
      assert.ok(await evaluate(disabled));
      const detail = el("order-detail");
      const reads = await evaluate("window.opsReads");
      await evaluate(detail + ".querySelector('input:not([type=checkbox])').focus()");
      await call("Input.insertText", { text: "Confirmare QA" });
      await delay(150);
      await evaluate(detail + ".querySelector('[role=checkbox], input[type=checkbox]').click()");
      await until("!(" + disabled + ")", 3000);
      const beforeSubmit = await evaluate("window.queries.length");
      await tap("payment-submit-refund");
      await until("window.refundBody?.confirmed && window.opsReads > " + reads, 5000);
      assert.equal(await evaluate("window.refundBody.expectedRefundBani"), 10000);
      assert.ok(await evaluate("window.refundedId.startsWith('bf31e7ab')"));
      await until("document.body.innerText.includes('7 comenzi') && !" + el("order-next"), 5000);
      // The first refresh must reset the cursor even if page two would still have rows.
      assert.equal(await evaluate("window.queries[" + beforeSubmit + "].cursor ?? null"), null);
      assert.equal(await evaluate("window.queries.at(-1).state"), "paid");
      assert.ok(await evaluate("window.queries.at(-1).ticketTypeId.endsWith('070') && !window.queries.at(-1).cursor"));
      await tap("order-tab-types");
      await until(el("order-stock") + ".innerText.includes('15.900')", 5000);
      assert.ok(await evaluate("window.queries.every(q=>q.orderView && q.eventId.endsWith('010'))"));
      console.log(client, "orders, details, types, paging, filter, export, confirmation and refresh OK");
    } catch (error) {
      console.log(await evaluate("document.body.innerText.slice(0,320)"));
      throw error;
    }
  });
}
const client = process.argv[2] || "next";
check(client, client === "next" ? 8085 : 8083).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
