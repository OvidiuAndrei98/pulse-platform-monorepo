import { resources } from '../i18n/resources';
import { studioFreePlaces, type StudioOperations } from "../studio/operations";
import { fitsZone,totalItems,type Deposit,type Overview,type Items,type WardrobeEvent,type Zone } from './model';
export type WardrobeTask = 'receive' | 'pickup' | 'stored' | 'setup' | 'history' | 'unclaimed';
export const operatorAccount = (role: unknown) => role === 'organizer' || role === 'admin';
export const wardrobeTasks = (manage: boolean): WardrobeTask[] => ['receive','pickup','stored','unclaimed',...(manage ? ['setup' as const]:[]),'history'];
export function wardrobeTaskGroups(archive: boolean, manage: boolean) {
  const primary: WardrobeTask[] = archive ? ['unclaimed', 'pickup'] : ['receive', 'pickup', 'stored'];
  const secondary = wardrobeTasks(manage).filter(task => !primary.includes(task) && (archive ? task !== 'receive' && task !== 'stored' : task !== 'unclaimed'));
  return { primary, secondary };
}
export function wardrobeFreePlaces(zones: Zone[]) {
  return zones.reduce((free, zone) => free + (zone.enabled ? Math.max(0, zone.capacity - zone.occupied) : 0), 0);
}

function availability(free: number | "closed" | "configure" | undefined, ro: boolean) {
  const copy = resources[ro ? "ro" : "en"].translation.wardrobeSetup;
  if (typeof free !== "number" || !Number.isFinite(free)) {
    return { label: typeof free === "string" ? copy[free] : "—", color: "#A8A8B3" };
  }
  if (free <= 0) return { label: copy.full, color: "#FF8C99" };
  const template = free === 1 ? copy.freePlaces_one
    : ro && free % 100 >= 1 && free % 100 <= 19 ? resources.ro.translation.wardrobeSetup.freePlaces_few
    : copy.freePlaces_other;
  return { label: template.replace("{{count}}", String(free)), color: "#55E4BE" };
}

export function studioWardrobeAvailability(desk: StudioOperations["cloakroom"] | undefined, ro: boolean) {
  if (desk?.capacity === 0) return availability(desk.zones ? "closed" : "configure", ro);
  return availability(studioFreePlaces(desk), ro);
}

export function heldPlacesLabel(count: number, ro: boolean) {
  const copy = resources[ro ? "ro" : "en"].translation.wardrobeSetup;
  return (count === 1 ? copy.heldPlaces_one : copy.heldPlaces_other).replace("{{count}}", String(count));
}

// The zone API already includes active reservations in occupied.
export function zoneAvailability(zone: Zone, ro: boolean) {
  return availability(zone.enabled ? zone.capacity - zone.occupied : "closed", ro);
}

export function wardrobeAvailability(zones: Zone[], ro: boolean) {
  const free = wardrobeFreePlaces(zones);
  const status = !zones.length ? "configure" : zones.some(zone => zone.enabled) ? free : "closed";
  return { free, ...availability(status, ro) };
}
export function wardrobeTabLabel(task:WardrobeTask,ro:boolean):string {
  if (task === 'stored') return ro ? 'Depozitate' : 'Stored';
  if (task === 'pickup') return ro ? 'Restituire' : 'Return';
  return resources[ro ? 'ro' : 'en'].translation.wardrobe.tabs[task];
}
export function wardrobeEventPhase(event:WardrobeEvent,now=Date.now()):'live'|'upcoming'|'active'|'other' {
  const start=Date.parse(event.startTime??''),end=Date.parse(event.endTime??'');
  if(event.status&&!['published','scheduled','live'].includes(event.status)||Number.isFinite(end)&&end<=now)return 'other';
  if(Number.isFinite(start)&&start>now)return 'upcoming';
  return Number.isFinite(start)&&Number.isFinite(end)?'live':'active';
}
export function wardrobeEventPhaseLabel(event:WardrobeEvent,ro:boolean):string {
  return resources[ro ? 'ro' : 'en'].translation.wardrobe.phases[wardrobeEventPhase(event)];
}
export function filterWardrobeEvents(events: readonly WardrobeEvent[], view: "active" | "past", search: string, now = Date.now()) {
  const query = search.trim().toLocaleLowerCase();
  return events.filter(event => {
    const past = Date.parse(event.endTime ?? "") <= now || ["completed", "cancelled"].includes(event.status ?? "");
    if (past !== (view === "past")) return false;
    if (!query) return true;
    return [event.title, event.location, deskEventDate(event, false), deskEventDate(event, true), event.startTime?.slice(0, 10)]
      .some(value => value?.toLocaleLowerCase().includes(query));
  });
}
export const taskDeposits = (task:WardrobeTask|null,rows:Deposit[]):Deposit[] => task==='receive'?[]:task==='pickup'?rows.filter(row=>row.status==='stored'):rows;
export function changeItemCount(current:Items,key:keyof Items,delta:1|-1,max?:Items):Items {
  if(delta===1&&(totalItems(current)>=20||current[key]>=(max?.[key]??20)))return current;
  return {...current,[key]:Math.max(0,current[key]+delta)};
}
export function wardrobeFlow(ro: boolean) {
  return resources[ro ? 'ro' : 'en'].translation.wardrobe.flow;
}
export function availableZones(items: Items,zones:Zone[]) { return zones.filter(zone=>fitsZone(items,zone)&&zone.capacity>zone.occupied); }
export function canReserveBelongings(items: Items,zoneId:string,zones:Zone[],accepting:boolean) {return accepting&&totalItems(items)>0&&availableZones(items,zones).some(zone=>zone.id===zoneId);}
export function wardrobeEventDescription(event:WardrobeEvent,ro:boolean) {const at=event.startTime ? Date.parse(event.startTime):NaN;return [Number.isFinite(at)?new Intl.DateTimeFormat(ro?'ro-RO':'en-GB',{dateStyle:'medium',timeStyle:'short'}).format(new Date(at)):'',event.location].filter(Boolean).join(' · ');}

/** Use the authoritative deadlines. Subtracting elapsed wall time also survives backgrounding. */
export function deskCountdown(deadline: string | null | undefined, now = Date.now()) {
  const end = Date.parse(deadline ?? "");
  if (!Number.isFinite(end)) return null;
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function deskStatus(d: Deposit | undefined, overview: Overview | undefined, now = Date.now()) {
  const reserved = d?.status === "reserved";
  const request = d?.status === "stored" && d.pickupExpiresAt;
  const countdown = deskCountdown(reserved ? d.reservedUntil : request || undefined, now);
  const expired = countdown === "0:00";
  const lastChange = d?.status === "stored" && !request
    ? overview?.audit.find(row => row.depositId === d.id) : undefined;
  return {
    countdown,
    locked: reserved && !expired,
    expired,
    declined: lastChange?.action === "customer-confirm" && lastChange.details.approved === false,
  };
}

export function occupiedPlaces(zones: Zone[]) {
  const occupied = zones.reduce((count, zone) => count + zone.occupied, 0);
  const capacity = zones.reduce((count, zone) => count + zone.capacity, 0);
  return { occupied, capacity, fraction: capacity ? Math.min(1, occupied / capacity) : 0 };
}

export function deskEventDate(event: WardrobeEvent, ro: boolean) {
  const at = Date.parse(event.startTime ?? "");
  const date = Number.isFinite(at)
    ? new Intl.DateTimeFormat(ro ? 'ro-RO' : 'en-GB', { day: "numeric", month: "short" }).format(at) : "";
  return [date, event.location].filter(Boolean).join(" · ");
}

export function wardrobeDeskText(ro: boolean) {
  return {
    approved: ro ? "Clientul a confirmat" : "Customer approved",
    addZone: ro ? "Adaugă zonă" : "Add a zone",
    open: ro ? "Deschide garderoba" : "Open cloakroom",
    search: ro ? "Caută după nume sau dată" : "Search by name or date",
    verify: ro ? "Verifică starea" : "Check status",
    cancelPickup: ro ? "Anulează solicitarea" : "Cancel request",
    profileConfirm: ro ? "Confirmare în profil" : "Approval in profile",
    waitingHint: ro ? "Clientul confirmă în SPOTTR. Păstrează obiectele până primești acordul." : "The customer confirms in SPOTTR. Keep the items until they approve.",
    approvedHint: ro ? "Confirmă restituirea după ce clientul primește obiectele." : "Confirm the return after handing the items to the customer.",
    handover: ro ? "Predă obiectele" : "Hand over the items",
    rename: ro ? "Redenumește" : "Rename",
    saveZone: ro ? "Salvează numele" : "Save name",
    profile: ro ? "QR din profil" : "Profile QR",
    scan: ro ? "Scanează profilul" : "Scan profile",
    ask: ro ? "Cere codul din profilul SPOTTR" : "Ask for the SPOTTR profile code",
    profileCode: ro ? "Cod profil" : "Profile code",
    codePlaceholder: ro ? "Introdu manual" : "Enter manually",
    lookup: ro ? "Caută" : "Search",
    occupied: ro ? "Locuri ocupate" : "Occupied places",
    storedItems: ro ? "Obiecte depozitate" : "Stored items",
    identified: ro ? "Profil identificat" : "Profile identified",
    change: ro ? "Schimbă" : "Change",
    intake: ro ? "Ce preiei?" : "What are you storing?",
    chooseZone: ro ? "Alege zona" : "Choose a zone",
    assigned: ro ? "Locul se alocă la rezervare." : "A place is assigned on reservation.",
    time: ro ? "Timp rămas" : "Time left",
    expired: ro ? "Rezervarea a expirat. Rezervă un loc nou." : "Reservation expired. Reserve a new place.",
    requestExpired: ro ? "Cererea a expirat. Cere din nou aprobarea." : "Request expired. Ask for approval again.",
    declined: ro ? "Clientul a refuzat predarea." : "The customer declined the handover.",
    received: ro ? "Obiecte restituite" : "Items returned",
    complete: ro ? "Predare înregistrată" : "Handover recorded",
    free: ro ? "Loc eliberat" : "Place released",
    partial: ro ? "Restituire parțială" : "Partial return",
    client: ro ? "Client" : "Customer",
    items: ro ? "Obiecte" : "Items",
    remaining: ro ? "În depozit" : "Still in storage",
    available: ro ? "Locul este din nou disponibil." : "The place is available again.",
    occupiedStill: ro ? "Locul rămâne ocupat până la restituirea ultimului obiect." : "The place stays occupied until the final item is returned.",
    next: ro ? "Caută alt client" : "Find another customer",
    reserve: ro ? "Rezervă locul" : "Reserve place",
    live: ro ? "Live acum" : "Live now",
    operator: ro ? "Operatorii depun obiecte și cer aprobarea clientului la restituire." : "Operators store items and return them with customer approval.",
    supervisor: ro ? "Supervizorii pot înregistra și recuperări motivate, fără aprobarea din aplicație." : "Supervisors can also record a recovery with a reason when in-app approval is unavailable.",
    recoverHelp: ro
      ? "Organizatorul sau supervizorul poate preda fără confirmarea din aplicație. Explică verificarea în 12–300 de caractere, fără date din acte."
      : "The organizer or supervisor can hand over without in-app approval. Describe your checks in 12–300 characters without including ID details.",
    askSupervisor: ro ? "Cere ajutorul supervizorului" : "Ask a supervisor for help",
    requestHelp: (event: string, zone: string) => ro
      ? `Avem nevoie de un supervizor pentru o recuperare la garderobă. ${event} · ${zone}`
      : `We need a supervisor for an assisted recovery at the cloakroom. ${event} · ${zone}`,
    copyRequest: ro ? "Copiază și trimite mesajul supervizorului." : "Copy this message and send it to the supervisor.",
  };
}
