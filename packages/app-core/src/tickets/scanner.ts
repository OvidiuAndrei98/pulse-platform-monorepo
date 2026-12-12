export function scannerLabels(ro: boolean) {
  return {
    validate: ro ? "Validare" : "Validation",
    choose: ro ? "Alege evenimentul pentru care lucrezi." : "Choose the event you’re working at.",
    live: ro ? "Live acum" : "Live now",
    searchEvent: ro ? "Caută după nume sau dată" : "Search by name or date",
    previous: ro ? "Anterioare" : "Previous",
    upcoming: ro ? "Urmează" : "Upcoming",
    history: ro ? "Istoric validări" : "Entry history",
    viewHistory: ro ? "Vezi istoricul" : "View history",
    open: ro ? "Deschide scannerul" : "Open scanner",
    noLive: ro ? "Niciun eveniment live" : "No live events",
    quick: ro ? "Acces rapid" : "Quick access",
    checked: ro ? "Intrări validate" : "Validated entries",
    valid: ro ? "Acces permis" : "Access granted",
    validHint: ro ? "Intrarea a fost înregistrată." : "Entry recorded.",
    used: ro ? "Deja validat" : "Already scanned",
    usedHint: ro ? "Biletul a fost folosit. Nu permite o a doua intrare." : "This ticket has been used. Do not admit again.",
    invalid: ro ? "Cod nerecunoscut" : "Code not recognized",
    checkCode: ro ? "Verifică evenimentul și codul de pe bilet." : "Check the event and the code on the ticket.",
    invalidHint: ro ? "Intrarea nu a fost înregistrată." : "Entry was not recorded.",
    provisional: ro ? "Validare locală. Așteaptă sincronizarea." : "Saved on this device. Synchronization pending.",
    stored: ro ? "Salvate local" : "Saved on this device",
    synced: ro ? "Intrări sincronizate" : "Synced entries",
    offlineTitle: ro ? "Validare offline" : "Offline validation",
    reconnect: ro ? "Verifică din nou conexiunea" : "Check connection again",
    locallySaved: ro ? "Salvate local, în așteptare" : "Saved locally, pending sync",
    unavailable: ro ? "Indisponibil" : "Unavailable",
    package: ro ? "Pachet offline" : "Offline package",
    all: ro ? "Toate biletele" : "All tickets",
    scanned: ro ? "Scanate" : "Scanned",
    search: ro ? "Caută după nume sau cod" : "Search by name or code",
    entries: ro ? "Intrări" : "Entries",
    count: ro ? "intrări înregistrate" : "entries recorded",
    pending: ro ? "de validat" : "remaining",
    new: ro ? "Nevalidat" : "Not scanned",
    unnamed: ro ? "Invitat" : "Guest",
    empty: ro ? "Nu am găsit bilete." : "No tickets found.",
    scan: ro ? "Scanează biletul" : "Scan ticket",
    team: ro ? "Echipă" : "Team",
    offline: ro ? "Mod offline" : "Offline mode",
    ready: ro ? "Pregătit" : "Ready",
    next: ro ? "Următorul bilet" : "Next ticket",
    manual: ro ? "Cod de pe bilet sau QR" : "Ticket code or QR",
    onlineOnly: ro ? "Codul scurt necesită internet. Offline, scanează QR-ul." : "Short codes require internet. Scan the QR offline.",
    tooMany: ro ? "Prea multe încercări. Așteaptă un minut." : "Too many attempts. Wait a minute.",
    uncertain: ro ? "Intrare neconfirmată. Verifică istoricul înainte de a permite accesul." : "Entry unconfirmed. Check the history before admitting.",
  };
}

/** A local validation may conflict with another device. Only server totals
 * are confirmed, even when the offline journal still contains pending scans. */
export function offlineEntrySummary(
  labels: ReturnType<typeof scannerLabels>,
  confirmed: { totalScanned: number; totalTickets: number } | undefined,
  pending: number,
  ready: boolean,
) {
  return [
    [labels.synced, confirmed ? `${confirmed.totalScanned} / ${confirmed.totalTickets}` : "–"],
    [labels.locallySaved, String(pending)],
    [labels.package, ready ? labels.ready : labels.unavailable],
  ] as const;
}

export type GateEvent = {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  locationName?: string;
  bannerUrl?: string;
  status: string;
};

// Only the scanner endpoint (or its local journal) can grant access to the
// scanner. The organizer catalog contributes read-only links to past entries.
export function scannerGroups<T extends GateEvent>(
  assigned: readonly T[], archive: readonly GateEvent[], query: string, language: string, now: number,
) {
  const clean = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const search = clean(query);
  function matches(event: GateEvent) {
    if (!search) return true;
    const date = new Date(event.startTime);
    if (!Number.isFinite(date.getTime())) return false;
    return clean([event.title, event.locationName, event.startTime.slice(0, 10),
      date.toLocaleDateString(language), date.toLocaleDateString(language, { day: "numeric", month: "long" }),
      date.toLocaleDateString(language, { day: "numeric", month: "short" })].join(" ")).includes(search);
  }
  const byTime = (a: GateEvent, b: GateEvent) => Date.parse(a.startTime) - Date.parse(b.startTime) || a.id.localeCompare(b.id);
  const known = new Set(assigned.map(({ id }) => id));
  const active = assigned.filter(e => Date.parse(e.endTime) > now && matches(e)).sort(byTime);
  const live = active.filter(e => Date.parse(e.startTime) <= now);
  const upcoming = active.filter(e => Date.parse(e.startTime) > now);
  const previous = [...assigned.filter(e => Date.parse(e.endTime) <= now),
    ...archive.filter(e => !known.has(e.id) && ["completed", "published"].includes(e.status) && Date.parse(e.endTime) <= now)]
    .filter(matches).sort((a,b) => -byTime(a,b));
  return { live, upcoming, previous };
}

export function scannerOutcome(status: string, ro: boolean) {
  const copy = scannerLabels(ro);
  switch (status) {
    case "valid":
      return { title: copy.valid, hint: copy.validHint, color: "#78d8ba", icon: "check" };
    case "already_validated":
      return { title: copy.used, hint: copy.usedHint, color: "#eac074", icon: "warning" };
    case "invalid":
      return { title: copy.invalid, hint: copy.invalidHint, color: "#ff255c", icon: "error" };
    case "wrong_event":
      return { title: ro ? "Bilet pentru alt eveniment" : "Ticket for a different event", hint: copy.invalidHint, color: "#ff255c", icon: "error" };
    case "revoked":
      return { title: ro ? "Bilet revocat" : "Ticket revoked", hint: copy.invalidHint, color: "#ff255c", icon: "error" };
    default:
      return { title: undefined, hint: status === "accepted" || status === "offline_valid" ? copy.provisional : undefined,
        color: "#eac074", icon: "warning" };
  }
}
