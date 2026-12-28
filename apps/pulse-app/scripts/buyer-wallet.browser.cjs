// Isolated development preview. Never sends a purchase or opens a provider.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const jsQR = require("jsqr");
const { crc32 } = require("node:zlib");
const { PNG } = require(require.resolve("pngjs", { paths: [require.resolve("qrcode")] }));
const { withBrowser } = require("../../spottr-native/tests/browser-harness.cjs");
const account = require("./studio-account-fixture.cjs");
const root = path.resolve(__dirname, "../../../.dev/ticketing-20261228/entry-web");
const base = "http://127.0.0.1:8085";
const id = "00000000-0000-4000-8000-000000000002";
fs.mkdirSync(root, { recursive: true });

// jsPDF embeds one FlateDecode RGB page with a PNG predictor. Extract that
// image from the final PDF bytes, keeping the exact compressed pixel stream.
function decodePage(pdf) {
  const source = pdf.toString("latin1");
  assert.ok(source.startsWith("%PDF-"));
  const index = source.search(/\/Subtype\s*\/Image\b/);
  assert.ok(index > 0);
  const data = source.indexOf("stream\n",index)+7;
  const meta = source.slice(index,data);
  const field = key => Number(meta.match(new RegExp("/"+key+"\\s+(\\d+)"))?.[1]);
  assert.match(meta,/\/DeviceRGB/);
  assert.match(meta,/\/FlateDecode/);
  assert.ok(field("Predictor")>=10 && field("Predictor")<=15);
  const int = n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
  const chunk = (name,bytes)=>{
    const body=Buffer.concat([Buffer.from(name),bytes]);
    return Buffer.concat([int(bytes.length),body,int(crc32(body))]);
  };
  const header = Buffer.concat([int(field("Width")),int(field("Height")),Buffer.from([8,2,0,0,0])]);
  const png = Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),chunk("IHDR",header),
    chunk("IDAT",pdf.subarray(data,data+field("Length"))),chunk("IEND",Buffer.alloc(0))]);
  fs.writeFileSync(path.join(root,"ticket-pdf-page.png"),png);
  const {data:rgba,width,height}=PNG.sync.read(png);
  const code=jsQR(new Uint8ClampedArray(rgba),width,height);
  assert.equal(code?.data,"a".repeat(64));
  console.log("PASS extracted final PDF image",width,height,"and read the expected QR");
}

function install(account, id) {
  if (location.origin !== "http://127.0.0.1:8085") return;
  const query = new URLSearchParams(location.search);
  const language = query.get("qaLang") || "en";
  account(language);
  localStorage.setItem("i18nextLng", language);
  const original = window.fetch;
  const qa = window.buyerQA = { opens: 0, grants: 0, purchases: [], bookings: [], saves: 0 };
  const time = delta => new Date(Date.now() + 3600000 * delta).toISOString();
  const times = { startsAt: time(-15), endsAt: time(1) };
  const general = { id: "general", name: "General", priceRon: 100, capacity: 7, ticketsSold: 0, startSales: times.startsAt, endSales: times.endsAt };
  const group = { ...general, id: "early", name: "Early access", accessPolicy: { ...times, perOrder: 7, limit: 7 },
    groupOffer: { ...times, size: 4, limit: 4, perOrder: 2, totalPriceRon: 320, individualSales: true } };
  const event = { id, title: "After Dark · TEST", startTime: time(3), endTime: time(10),
    accessStartsAt: time(2), accessEndsAt: time(8), locationName: "Expo", status: "published",
    description: "Synthetic development preview", city: "Cluj-Napoca", latitude: 46.77, longitude: 23.59,
    category: "TECHNO", stats: { isFavorited: false, goingCount: 0 }, lineup: [], bannerUrl: "/party-event.webp",
    commissionRateBps: 500, commissionPerTicketBani: 150, hasLockedTickets: true,
    organizerId: id.slice(0, -1) + "5", ticketTypes: query.has("lockedOnly") ? [] :
      [query.has("friends") ? {...general,groupOffer:group.groupOffer} : general] };
  const tickets = ["a","b","c","d"].map((char,index) => ({
    ...event, eventId: event.id, eventTitle: event.title, id: char, orderId: "test-order", validationHash: char.repeat(64),
    manualCode: "12345678901"+index, isValidated: false, ticketTypeName: "General", priceRon: 80,
    ticketPriceBani:8000,ticketingFeeBani:550,paidTotalBani:8550,
    walletProviders: index === 0 ? ["google"] : undefined, transferBlocked: index === 1,
  }));
  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function() {
    if (this.download && this.href.startsWith("blob:")) {
      original(this.href).then(response=>response.blob()).then(blob=>{
        const reader=new FileReader();
        reader.onload=()=>{qa.pdf=reader.result.split(",")[1];};
        reader.readAsDataURL(blob);
      });
      return;
    }
    if (this.origin === "https://pay.google.com") { qa.opens++; return; }
    originalClick.call(this);
  };
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1")[1];
    if (!route) return original(input, init);
    const body = async () => JSON.parse(init?.body || await input.clone().text());
    if (route === "/users/me/tickets") {
      if (qa.fail) throw new TypeError("Synthetic outage");
      return Response.json(query.has("session_id")?tickets.slice(0,1):tickets);
    }
    if (route === "/checkout/reconcile") return Response.json({status:"completed",orderId:"test-order"});
    if (route.endsWith("/wallet")) {
      qa.saves++;
      if (url.searchParams.get("provider") !== "google") return Response.json({}, {status:400});
      await new Promise(resolve => setTimeout(resolve,300));
      return Response.json({ url: "https://pay.google.com/gp/v/save/synthetic.test" });
    }
    if (route === "/events/"+id) return Response.json(event);
    if (route === "/friends") return Response.json(["a","b","c","d"].map(id=>({id,username:"Test "+id})));
    if (route.startsWith("/profiles/")) return Response.json({ id:event.organizerId, username:"QA Venue", role:"organizer", followsOrganizer:false, relationship:"none" });
    if (route.includes("/organizer/profile/")) return Response.json({isVerified:true, verificationStatus:"approved",companyName:"QA Venue"});
    if (route.endsWith("/tickets/unlock")) {
      qa.grants++;
      if ((await body()).code!=="DEMO-CODE") return Response.json({}, {status:403});
      return Response.json({ticket: query.has("free")?{...general,id:"free",priceRon:0,accessPolicy:group.accessPolicy}:group,
        unlockToken:"syntheticGrant",expiresAt:time(1)});
    }
    if (route === "/users/me/billing-details") return Response.json({ details: {
      type:"individual",name:"QA Buyer",address:"QA 1",city:"Cluj-Napoca",county:"Cluj",country:"Romania",
      taxId:"",registrationNumber:"",sector:"",
    }});
    if (route.endsWith("/tickets/purchase")) { qa.purchases.push(await body()); return Response.json({}, {status:409}); }
    if (route.endsWith("/tickets/book")) { qa.bookings.push(await body()); return Response.json({}, {status:409}); }
    if (route.endsWith("/social")) return Response.json({friends:[],goingCount:0,interestedCount:0});
    return original(input,init);
  };
}

withBrowser(async ({ call, evaluate, until, click, input, delay }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs", { urls: ["https://*", "http://127.0.0.1:8080/*", "http://localhost:8080/*"] });
  await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + install + ")(" + account + "," + JSON.stringify(id) + ")" });
  const el = key => "document.querySelector('[data-testid=" + key + "]')";
  const shot = async name => {
    await evaluate("document.querySelector('nextjs-portal')?.setAttribute('style','display:none')");
    const result = await call("Page.captureScreenshot", { format:"png" });
    const data = Buffer.from(result.data,"base64");
    fs.writeFileSync(path.join(root,name+".png"),data);
    return PNG.sync.read(data);
  };
  const size = async (width,height) => {
    await call("Emulation.setDeviceMetricsOverride", { width, height, mobile:width<600, deviceScaleFactor:1 });
    await delay(550);
  };
  const open = async (url,target) => {
    await call("Page.navigate",{url:base+url});
    await until("window.buyerQA && "+el(target),50000);await delay(400);
  };
  const unlock = async code => {
    await input("ticket-access-code",code);
    await click("ticket-access-submit");
  };
  const advance = async () => {
    await until(el("checkout-next")+".disabled===false");
    await evaluate(el("checkout-next")+".click()");
  };
  const checkout = async () => {
    await evaluate(el("event-open-checkout")+".click()");
  };
  try {
    await size(390,844);
    await open("/users/me/tickets?qaRole=user&qaLang=ro","tickets-qr-"+id);
    await click("tickets-qr-"+id);
    await until("document.querySelector('[data-ticket-qr]') && "+el("wallet-google"));
    await delay(800);
    for(const [w,h] of [[390,844],[320,568],[1280,800]]) {
      await size(w,h);
      const screen=await shot("wallet-"+w);
      const qr=jsQR(new Uint8ClampedArray(screen.data),screen.width,screen.height);
      assert.equal(qr?.data,"a".repeat(64),"Read actual rendered QR at "+w);
    }
    await evaluate(el("wallet-google")+".click();"+el("wallet-google")+".click()");
    await until("buyerQA.opens===1");
    assert.equal(await evaluate("buyerQA.saves"),1);
    await click("ticket-download");
    await until("buyerQA.pdf",45000);
    const pdf=Buffer.from(await evaluate("buyerQA.pdf"),"base64");
    fs.writeFileSync(path.join(root,"ticket-demo.pdf"),pdf);
    decodePage(pdf);
    await click("ticket-next");
    await until(el("transfer-blocked"));
    assert.equal(await evaluate("!!("+el("wallet-google")+"||"+el("ticket-transfer")+")"),false);
    await shot("wallet-blocked");
    console.log("PASS actual QR decoding, ticket paging, unconfigured provider, blocked transfer and single save");
    await size(390,844);
    await open("/checkout/success?qaRole=user&session_id=cs_test_demo&event_id="+id,"checkout-view-tickets");
    await until(el("wallet-google"));
    await delay(1000);
    await shot("wallet-confirmation");
    await size(320,568);
    await shot("wallet-confirmation-320");
    await size(390,844);
    await open("/events/"+id+"?qaRole=user","ticket-access-toggle");
    await click("event-ticket-general-plus");
    await click("ticket-access-toggle");
    await unlock("wrong");
    await until(el("ticket-access-code")+".getAttribute('aria-invalid')==='true'");
    await unlock("DEMO-CODE");
    await until(el("event-group-early-plus"));
    assert.equal(await evaluate(el("event-ticket-general-quantity")+".textContent"),"1");
    await click("event-ticket-general-minus");
    await click("event-group-early-plus");
    for(let i=0;i<3;i++)await click("event-ticket-early-plus");
    assert.ok(await evaluate(el("event-group-early-plus")+".disabled && "+el("event-ticket-early-plus")+".disabled"));
    assert.ok(await evaluate("!(/DEMO-CODE|syntheticGrant/.test(JSON.stringify([location.href,localStorage,sessionStorage,history.state])))"));
    await evaluate(el("event-group-early")+".scrollIntoView({block:'center'})");
    await delay(500);await shot("bundle");
    await checkout();
    await until(el("checkout-group-early"));
    await delay(750);await shot("bundle-cart");
    assert.ok(await evaluate("document.body.innerText.includes('Promo codes cannot')"));
    await advance();await until("document.querySelector('aside[role=dialog] input[type=email]')");
    await advance();await until(el("checkout-next")+".textContent.toLowerCase().includes('pay')");
    await advance();await until("buyerQA.purchases.length===1");
    const purchase=await evaluate("buyerQA.purchases[0]");
    assert.equal(purchase.promoCode,undefined);
    assert.deepEqual(purchase.items,[{ticketTypeId:"early",quantity:7,groupCount:1,unlockToken:"syntheticGrant"}]);
    assert.equal(purchase.expectedTotalBani,66150);
    console.log("PASS private grant, unchanged basket, stock, price/fees, promo exclusion and purchase payload");
    await open("/events/"+id+"?qaRole=user&lockedOnly&free","ticket-access-toggle");
    assert.equal(await evaluate("!!"+el("event-ticket-general")),false);
    await click("ticket-access-toggle");await unlock("DEMO-CODE");
    await until(el("event-ticket-free-plus"));
    await click("event-ticket-free-plus");await checkout();
    await until("buyerQA.bookings.length===1");
    assert.deepEqual(await evaluate("buyerQA.bookings[0].items"),[{ticketTypeId:"free",quantity:1,unlockToken:"syntheticGrant"}]);
    console.log("PASS protected-only event and free reservation payload");
    await open("/events/"+id+"?qaRole=user&friends","ticket-access-toggle");
    await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Get tickets for friends')).click()");
    await until(el("outing-recipient-a"));
    for (const friend of ["a","b","c","d"]) await evaluate(el("outing-recipient-"+friend)+".click()");
    await click("outing-group-general-plus");
    await until(el("outing-group-general-quantity")+".textContent==='1'");
    await shot("bundle-friends");
    await click("outing-recipients-continue");
    await until(el("checkout-group-general"));
    await advance();await until("document.querySelector('aside[role=dialog] input[type=email]')");
    await advance();await until(el("checkout-next")+".textContent.toLowerCase().includes('pay')");
    await advance();await until("buyerQA.purchases.length===1");
    const friends=await evaluate("buyerQA.purchases[0]");
    assert.deepEqual(friends.items,[{ticketTypeId:"general",quantity:4,groupCount:1}]);
    assert.deepEqual(friends.outing.recipientIds,["a","b","c","d"]);
    assert.equal(friends.expectedTotalBani,34200);
    console.log("PASS explicit friend recipients with a group pack and unchanged person count");
  } catch(error) {
    await shot("buyer-issue");
    throw error;
  }
}).catch(error=>{console.error(error.message.slice(0,1000));process.exitCode=1;});
