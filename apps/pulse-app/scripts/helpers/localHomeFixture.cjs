function localHomeFixture(nowMs, city = "Bucuresti") {
  const titles = [
    "Subsol Sessions", "Neon Pulse", "Vinil de noapte", "Chromatic Frequencies", "House of Rhythm",
    "Low End Theory", "Pulse & Bass", "Techno Meridian", "Midnight Frequencies", "Studio Afterhours",
    "Basement Tapes", "Night Shift", "Ecou de seară", "Analog Assembly", "Parallax", "Listening Room",
    "Echo Chamber", "Disco Balearic", "Nocturne", "Late Checkout", "All Night Jazz", "Stereo Garden", "Deep Space",
  ];
  const venues = ["Control Club", "Expirat", "Platforma Wolff", "Nook Club", "Apollo111", "Guesthouse"];
  const genres = ["TECHNO", "HOUSE", "HIP-HOP", "DRUM & BASS", "POP", "JAZZ"];
  const midnight = new Date(nowMs); midnight.setHours(24, 0, 0, 0);
  const events = titles.map((title, i) => {
    const start = i < 3 ? nowMs - (i + 1) * 1_800_000 :
      i < 13 ? nowMs + Math.floor((midnight.getTime() - nowMs) * (i - 2) / 11) : midnight.getTime() + (i - 13) * 86_400_000 + 64_800_000;
    return {
      id: "52000000-0000-4000-8000-" + (city === "Bucuresti" ? "01" : "02") + String(i).padStart(10, "0"), title, description: title + " · " + venues[i % venues.length],
      organizerId: "52000000-0000-4000-8000-990000000001", organizerName: "Night Sessions", status: "published",
      locationName: venues[i % venues.length], city, latitude: 44.4268 + i * .0007, longitude: 26.1025 - i * .001,
      category: genres[i % genres.length], vibe: "Energetic", isLive: i < 3, bannerUrl: "/party-event.webp",
      startTime: new Date(start).toISOString(), endTime: new Date(start + 14_400_000).toISOString(),
      stats: {isFavorited: false, goingCount: 0}, ticketTypes: [],
    };
  });
  const endsAt = new Date(nowMs + 86_400_000).toISOString();
  return { events, premium: {campaignId: "52000000-0000-4000-8000-980000000001", event: events[3], placement: "home_banner", endsAt},
    standard: {campaignId: "52000000-0000-4000-8000-980000000002", event: events[4], placement: "feed", endsAt} };
}
async function localHomePosters(photoUrl = "/party-event.webp") {
  const photo = new Image();
  photo.src = photoUrl;
  await photo.decode();
  const inks = ["#6c2b9f", "#cd294d", "#3254a4", "#284573", "#a2375c", "#228a79"];
  return inks.map((ink, i) => {
    const canvas = document.createElement("canvas"); canvas.width = 750; canvas.height = 520;
    const ctx = canvas.getContext("2d");
    ctx.filter = "grayscale(1)"; ctx.drawImage(photo, 0, 0, 820+i*28, 550+i*10); ctx.filter = "none";
    ctx.fillStyle = ink; ctx.globalCompositeOperation = "color"; ctx.fillRect(0,0,750,520); ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#ffffffb8"; ctx.font = "700 65px sans-serif";
    ctx.fillText(["TECHNO","HOUSE","HIP-HOP","DRUM & BASS","POP","JAZZ"][i],32,176);
    ctx.font = "600 16px sans-serif"; ctx.fillText("NIGHT SESSIONS   /   BUCUREȘTI",34,110);
    return canvas.toDataURL("image/jpeg",.74);
  });
}
// Runs in the browser so that we measure both the card and its painted artwork
// during the fade. A scaled image can move inside a perfectly stationary card.
async function measureHomeRotation(heroSelector, layerSelector) {
  const hero = document.querySelector(heroSelector);
  const initial = hero.getBoundingClientRect();
  let maxCardDelta = 0, maxArtworkDelta = 0, fadeFrames = 0;
  const deadline = performance.now() + 8000;
  while (performance.now() < deadline) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    const box = hero.getBoundingClientRect();
    maxCardDelta = Math.max(maxCardDelta, Math.abs(box.width - initial.width), Math.abs(box.height - initial.height));
    const layers = Array.from(hero.querySelectorAll(layerSelector));
    const fading = layers.filter(layer => {
      const opacity = Number(getComputedStyle(layer).opacity);
      return opacity > 0 && opacity < 1;
    });
    for (const layer of fading) {
      const art = layer.getBoundingClientRect();
      maxArtworkDelta = Math.max(maxArtworkDelta, Math.abs(art.width - box.width), Math.abs(art.height - box.height));
    }
    if (fading.length) fadeFrames++;
    else if (fadeFrames) break;
  }
  return { maxCardDelta, maxArtworkDelta, fadeFrames };
}
module.exports = { localHomeFixture, localHomePosters, measureHomeRotation };

