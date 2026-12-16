function install({ count, language = "en", scans = 0, hour, poster, capacity, cloakroom, finance = false, consumerHome = false, upcomingOnly = false, ticketSales = false }) {
  const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const user = { id: id(1), role: "organizer", username: "Studio QA", email: "studio@example.test",
    preferredLanguage: language, hasPassword: true, createdAt: "2026-01-01T00:00:00Z" };
  const time = days => new Date(Date.now() + days * 86400000).toISOString();
  const event = { id: id(10), organizerId: user.id, title: "After Dark", status: "published", category: "House",
    description: "An isolated event for Studio navigation", locationName: "QA Club", city: "Bucuresti",
    googlePlaceId: "ChIJ-qa", latitude: 44, longitude: 26, startTime: time(-1), endTime: time(12),
    vibe: "Energetic", vatPercentage: 21, organizerAbsorbsServiceFee: false, lineup: [],
    ticketTypes: capacity ? [{ id:id(70), name:"General Admission", capacity, priceRon:50, ticketsSold:1,
      ...(ticketSales && {startSales:time(-3),endSales:time(1)}) }] : [],
    stats: { totalTicketsSold: 1, totalTicketsScanned: 0, totalRevenueRon: 50, totalCheckIns: 0 } };
  const catalog = count == null ? [event, { ...event, id:id(11), title:"Sunrise", startTime:time(5) }] :
    Array.from({length: count}, (_, i) => ({...event, id:id(10+i), title:i ? "Sunrise "+i : event.title,
      startTime:time(upcomingOnly ? i+1 : i<2 ? -1 : i), endTime:time(i+12), bannerUrl:poster}));
  if (count > 12) catalog.push(
    {...event,id:id(50),title:"Editing",status:"draft"},
    {...event,id:id(51),title:"Last night",startTime:time(-3),endTime:time(-2),status:"completed"},
  );
  const campaigns = Array.from({ length: 10 }, (_, n) => ({
    eventId: event.id, id: id(30+n), eventTitle: n === 0 ? "ROOF TOP" : n === 1 ? "Other" : "Roof " + n,
    status: n === 1 ? "pending_payment" : n ? "completed" : "active", placement: "home_banner", plan: "one_day", amountRon: 100,
    impressionsCount: 21, clicksCount: 4, startsAt: time(-n-0.5), endsAt: time(0.5-n),
  }));
  const account = consumerHome && location.pathname === "/"
    ? { ...user, id: id(2), role: "user", username: "Profile QA" }
    : user;
  localStorage.setItem("spottr-native.session.v1", JSON.stringify({ token: "local-studio-test", user: account }));
  const original = window.fetch.bind(window);
  window.writes = [];
  window.searches = [];
  window.operations = [];
  window.fetch = (input, options = {}) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = url.pathname.split("/api/v1")[1];
    if (url.pathname === "/health") return Response.json({status:"ok"});
    if (!route && url.origin === location.origin) return original(input, options);
    if (!route) throw Error("Blocked external request");
    if (route === "/errors") return new Response(null, {status:204});
    if (route === "/dashboard/finance/payments/search") return Response.json({ items: [], total: 0 });
    if (route === "/dashboard/promotions/"+id(31)+"/reconcile" && options.method === "POST") {
      window.checks = (window.checks || 0) + 1;
      return new Promise(resolve => {
        window.finishCheck = () => resolve(Response.json({campaignId:id(31),status:"pending_payment"}));
      });
    }
    if (route.endsWith("/tickets/search")) {
      window.searches.push({route,body:JSON.parse(options.body)});
      return Response.json({tickets:[],matchedTickets:0,totalTickets:1,totalScanned:scans,
        ticketTypes:["General Admission", "VIP", "Early entry"].map((name,index) => ({id:id(70+index),name}))});
    }
    if (options.method && options.method !== "GET") window.writes.push(route);
    if (route === "/users/me") return Response.json(account);
    if (consumerHome && route === "/wardrobe/mine") return Response.json({ deposits: [], staffAccess: false });
    if (consumerHome && route === "/event-feed") return Response.json({ items: [] });
    if (consumerHome && route.endsWith("/social")) return Response.json({ friends: [], goingCount: 0, interestedCount: 0 });
    if (consumerHome && route === "/events" && url.searchParams.has("homeCity")) {
      return Response.json(catalog, { headers: { "X-Spottr-Home-City": url.searchParams.get("homeCity") } });
    }
    if (route === "/notifications") return Response.json({items:[], unreadCount:0});
    if (route.startsWith("/dashboard/organizer/profile/")) return Response.json({userId:user.id,
      verificationStatus:"approved", isVerified:true, stripeChargesEnabled:true, stripePayoutsEnabled:true});
    if (route === "/dashboard/events") return Response.json(catalog);
    const selected = catalog.find(e => route === "/dashboard/events/"+e.id);
    if (selected && window.editionScenario) {
      window.editionChecks++;
      const scenario = window.editionScenario;
      if (scenario === "gone") return Response.json({}, { status: 404 });
      if (scenario === "revoked") return Response.json({}, { status: 403 });
      return Response.json({
        ...selected, title: "Verified event",
        organizerId: scenario === "foreign" ? id(99) : selected.organizerId,
        id: scenario === "wrong" ? id(98) : selected.id,
      });
    }
    if (selected) return Response.json(selected);
    if (route.endsWith("/scans")) return Response.json({totalScans:scans,scans:scans ? [{
      ticketId:id(65), ticketType:"General Admission", validatedAt:time(0), scannedBy:{kind:"unknown",name:""}
    }] : []});
    if (route.endsWith("/operations")) window.operations.push(route);
    if (route.endsWith("/operations") && window.editionScenario && window.editionScenario !== "normal") {
      const error = window.editionScenario === "denied" ? "Nu ai acces la acest eveniment"
        : "This endpoint is not available in the preview proxy.";
      return Response.json({ error }, { status: window.editionScenario === "missing" ? 404 : 403 });
    }
    if (route.endsWith("/operations")) return Response.json({eventId:route.split("/").at(-2), asOf:time(0), totalTicketsSold:1,
      totalRevenueBani:5000, scans:{totalTickets:1,totalScanned:scans,minutes:[...Array(14).fill(0),scans],hour,duplicates:0,refusals:0,staff:1},
      cloakroom:{capacity:100,occupied:16,reserved:0,storedItems:2,zones:1,staff:0,...cloakroom},
      social:{attributedTickets:1,shares:3,groups:2,confirmations:2,attributedRevenueBani:5000}});
    if (finance && route === "/dashboard/finance") return Response.json(catalog.map(e => ({
      eventId: e.id, eventTitle: e.title, startTime: e.startTime, ticketsSold: 1,
      grossCollectedBani: 5000, platformFeeBani: 300, refundedBani: 0,
    })));
    if (route === "/dashboard/promotions") return Response.json(campaigns);
    if (route === "/dashboard/promotions/plans") return Response.json([
      { id:"one_day", placement:"home_banner", amountRon:100, days:1, reservationSeconds:900 }
    ]);
    if (route === "/dashboard/promotions/availability") return Response.json({available:true,availableSlots:5,totalSlots:5});
    return Response.json([]);
  };
}

// A direct link is a new document. Keep it isolated too, replacing the
// previous fixture only when the same browser starts a different scenario.
const fixtures = new WeakMap();
async function launchStudio({call, evaluate, until, delay}, options = {}) {
  await call("Network.enable");
  await call("Network.setBlockedURLs", {urls:["https://*", "http://localhost:8080/*", "http://127.0.0.1:8080/*"]});
  const previous = fixtures.get(call);
  if (previous) await call("Page.removeScriptToEvaluateOnNewDocument", {identifier:previous});
  const setup = await call("Page.addScriptToEvaluateOnNewDocument", {source:"("+install.toString()+")("+JSON.stringify(options)+")"});
  fixtures.set(call,setup.identifier);
  const el = id => `[...document.querySelectorAll('[data-testid="${id}"]')].find(n => n.offsetWidth)`;
  const wait = id => until(el(id), 8000);
  const act = async (id, twice = false) => {
    await wait(id);
    await evaluate(`{const node=${el(id)}; node.click(); ${twice ? "node.click();" : ""}}`);
    await delay(240);
  };
  const back = twice => act("flow-back", twice);
  const field = async (id, value) => {
    await wait(id);
    await evaluate(`{const input=${el(id)};input.focus();input.select()}`);
    await call("Input.insertText", {text:value});
    await delay(240);
  };
  const scroll = (id, y) => evaluate(`{
    let node=${el(id)};
    while (node && !["auto", "scroll"].includes(getComputedStyle(node).overflowY)) node=node.parentElement;
    if (node && ${y !== undefined}) node.scrollTop = ${y ?? 0};
    node?.scrollTop;
  }`);
  await call("Page.navigate", {url:"http://127.0.0.1:8083/dashboard/flow"});
  await until(el("flow-tab-studio"), 45000);
  return {el, wait, act, back, field, scroll};
}

module.exports = { launchStudio, install };
