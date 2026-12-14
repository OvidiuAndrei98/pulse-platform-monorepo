// Isolated Studio account for the local Expo/Next.js browser checks.
module.exports = function mock(language = "en") {
  if (!["http://127.0.0.1:8083", "http://127.0.0.1:8085"].includes(location.origin)) return;
  const role = new URLSearchParams(location.search).get("qaRole") || sessionStorage.qaRole;
  sessionStorage.qaRole = role;
  sessionStorage.setItem("spottr:home-location-requested", "1");
  localStorage.setItem("spottr.home.city.v1", "Bucuresti");
  localStorage.setItem("spottr:home-city", "Bucuresti");
  const user = { id: "00000000-0000-4000-8000-000000000001", username: "Studio QA",
    email: "studio@example.test", role, preferredLanguage: language, hasPassword: true, createdAt: "2026-01-01T00:00:00Z" };
  localStorage.setItem("spottr-native.session.v1", JSON.stringify({ token: "studio-fixture", user }));
  localStorage.setItem("pulse_token", "studio-browser-test");
  localStorage.setItem("i18nextLng", "en");
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.pathname === "/health") return Response.json({ status: "ok" });
    if (!url.pathname.includes("/api/v1/")) {
      if (url.origin === location.origin) return original(input, init);
      throw new Error("External fetch blocked");
    }
    const route = url.pathname.split("/api/v1")[1];
    if (route === "/users/me") return Response.json(user);
    if (route === "/dashboard/finance/payments/search") return Response.json({ items: [], total: 0 });
    if (route === "/dashboard/finance/documents/search") {
      const body = JSON.parse(init?.body ?? await input.clone().text());
      window.lastDocumentQuery = body;
      if (window.documentFailure) return Response.json({ error: "unavailable" }, { status: 503 });
      const items = ["buyer", "commission", "promotion"].map((collection, i) => ({
        id: "00000000-0000-4000-8000-00000000001" + i, collection, kind: "invoice",
        provider: "oblio", number: "100" + i, series: "QA", amountBani: (i+1)*1000,
        issuedAt: "2026-03-01T10:00:00Z", createdAt: "2026-03-01T10:00:00Z", status: "issued",
      })).filter(row => !body.collection || row.collection === body.collection);
      return Response.json({ items, providers: ["oblio"], total: items.length, unfilteredTotal: items.length });
    }
    if (route === "/spotify/search") return Response.json([{ id: "artist-qa", name: "Pilot", spotifyUrl: "https://open.spotify.com/artist/example" }]);
    if (role === "organizer" && sessionStorage.stripeScenario) {
      const mode = sessionStorage.stripeScenario;
      if (route === "/dashboard/stripe/account" && init?.method === "DELETE") {
        sessionStorage.stripeScenario = "connect";
        return new Response(null, { status: 204 });
      }
      if (route === "/dashboard/stripe/status" || route.startsWith("/dashboard/organizer/profile/")) {
        if (mode === "error") return Response.json({ error: "unavailable" }, { status: 503 });
        if (mode === "missing") return Response.json({}, { status: 404 });
        const verified = !["pending", "rejected"].includes(mode);
        const linked = ["active", "incomplete", "reconnect"].includes(mode);
        return Response.json({
          userId: user.id, companyName: "Studio QA", cui: "RO1234", fiscalAddress: "Studio Test 12", isVerified: verified,
          verificationStatus: verified ? "approved" : mode,
          organizerAgreementVersion: mode === "agreement" ? "2026-10-18" : "2026-12-13",
          stripeAccountId: linked ? "acct_qa" : undefined, stripeChargesEnabled: linked,
          stripePayoutsEnabled: linked && mode !== "incomplete",
          stripeReconnectRequired: route === "/dashboard/stripe/status" && mode === "reconnect",
        });
      }
    }
    if (route.startsWith("/dashboard/organizer/profile/")) return role === "admin"
      ? Response.json({}, { status: 404 })
      : Response.json({ userId: user.id, isVerified: true, verificationStatus: "approved" });
    if (route === "/notifications") return Response.json({ items: [], unreadCount: 0 });
    if (route === "/errors") return new Response(null, { status: 204 });
    return Response.json([]);
  };
};
