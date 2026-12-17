export type WalletTicket = {
  id: string;
  eventId: string;
  ticketTypeName: string;
  startTime: string;
  endTime: string;
  isValidated: boolean;
  validationHash: string;
  manualCode?: string;
  admissionBlocked?: boolean;
};

// Twelve Crockford symbols. Do not treat a short code as a QR payload or
// store it in the offline scanner. Older tickets remain scannable via QR.
export function manualEntryCode(value: string) {
  const code = value.trim().replace(/[ -]/g, '').toUpperCase();
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(code) ? code : undefined;
}

export function walletDisplayCode(ticket: WalletTicket, status: WalletStatus) {
  const code = status === 'active' && ticket.manualCode && manualEntryCode(ticket.manualCode);
  return code ? [code.slice(0, 4), code.slice(4, 8), code.slice(8)].join(' ') : ticket.id;
}
export type WalletStatus = 'active' | 'used' | 'expired' | 'unavailable';
export type WalletTab = 'active' | 'history';
export type TicketViewerMode = 'qr' | 'picker';
export type EventTickets<T = WalletTicket> = { eventId: string; tickets: T[] };

export function walletStatus(ticket: WalletTicket, now: number): WalletStatus {
  if (ticket.isValidated) return 'used';
  const end = Date.parse(ticket.endTime);
  if (!Number.isFinite(end) || end <= now) return 'expired';
  return hasTicketCode(ticket) ? 'active' : 'unavailable';
}

// The wallet API returns admitted records owned by this account, never pending
// checkout/gift rows. Used and expired owned tickets remain viewable as history.
export function hasTicketCode(ticket: WalletTicket) {
  return !ticket.admissionBlocked && typeof ticket.validationHash === 'string' && ticket.validationHash.trim().length > 0;
}

export function walletStatusLabel(status: WalletStatus) {
  return status === 'active' ? 'tickets.validForEntry' : status === 'unavailable' ? 'wallet.unavailable' : 'tickets.' + status;
}

export function walletGroups<T extends WalletTicket>(tickets: readonly T[], tab: WalletTab, now: number): EventTickets<T>[] {
  const groups = new Map<string, EventTickets<T>>();
  for (const ticket of tickets) {
    const group = groups.get(ticket.eventId);
    if (group) group.tickets.push(ticket);
    else groups.set(ticket.eventId, { eventId: ticket.eventId, tickets: [ticket] });
  }
  return [...groups.values()]
    .filter(group => group.tickets.some(ticket => walletStatus(ticket, now) === 'active') === (tab === 'active'))
    .sort((a, b) => ((Date.parse(a.tickets[0]!.startTime) - Date.parse(b.tickets[0]!.startTime)) * (tab === 'active' ? 1 : -1)) || a.eventId.localeCompare(b.eventId));
}

export function walletMonths<T extends WalletTicket>(groups: readonly EventTickets<T>[], language: string) {
  const months = new Map<string, { key: string; label: string; groups: EventTickets<T>[] }>();
  const format = new Intl.DateTimeFormat(language === 'ro' ? 'ro-RO' : 'en-GB', { timeZone: 'Europe/Bucharest', month: 'long', year: 'numeric' });
  const keyFormat = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit' });
  for (const group of groups) {
    const date = new Date(group.tickets[0]!.startTime);
    if (!Number.isFinite(date.getTime())) continue;
    const parts = keyFormat.formatToParts(date);
    const year = parts.find(part => part.type === 'year')?.value, month = parts.find(part => part.type === 'month')?.value;
    if (!year || !month) continue;
    const key = year + '-' + month;
    const entry = months.get(key);
    if (entry) entry.groups.push(group);
    else months.set(key, { key, label: format.format(date), groups: [group] });
  }
  return [...months.values()].sort((a, b) => b.key.localeCompare(a.key));
}

export function walletDate(startTime: string, language: string) {
  const date = new Date(startTime), locale = language === 'ro' ? 'ro-RO' : 'en-GB';
  if (!Number.isFinite(date.getTime())) return { day: '–', month: '', year: '', time: '', heading: '', clock: '' };
  const timeZone = 'Europe/Bucharest';
  const parts = new Intl.DateTimeFormat(locale, { timeZone, day: '2-digit', month: 'short', year: 'numeric' }).formatToParts(date);
  const part = (key: string) => parts.find(value => value.type === key)?.value ?? '';
  return {
    day: part('day'), month: part('month').replace('.', '').toUpperCase(), year: part('year'),
    time: new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(date),
    clock: new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date),
    heading: new Intl.DateTimeFormat(locale, { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(date),
  };
}

export function reconcileWalletTickets<T extends WalletTicket>(previous: readonly string[], tickets: readonly T[], eventId: string) {
  const fresh = new Map(tickets.filter(ticket => ticket.eventId === eventId).map(ticket => [ticket.id, ticket]));
  const result: T[] = [];
  for (const id of previous) {
    const row = fresh.get(id);
    if (row) { result.push(row); fresh.delete(id); }
  }
  return [...result, ...fresh.values()];
}

export function offsetToRevealTicket(offset:number, viewport:number, start:number, height:number) {
  if (height >= viewport || start < offset) return start;
  return start + height > offset + viewport ? start + height - viewport : offset;
}

const rememberedTickets = new Map<string, string>();
const memoryKey = (owner: string, eventId: string) => owner + ':' + eventId;
export function rememberWalletTicket(owner: string, eventId: string, id: string) {
  const key = memoryKey(owner, eventId);
  rememberedTickets.delete(key);
  rememberedTickets.set(key, id);
  if (rememberedTickets.size > 128) {
    const first = rememberedTickets.keys().next().value;
    if (first) rememberedTickets.delete(first);
  }
}

export function chooseWalletTicket<T extends WalletTicket>(owner: string, group: EventTickets<T>, now: number) {
  const previous = rememberedTickets.get(memoryKey(owner, group.eventId));
  const ready = group.tickets.filter(ticket => walletStatus(ticket, now) === 'active');
  return ready.find(ticket => ticket.id === previous) ?? ready[0] ??
    group.tickets.find(ticket => ticket.id === previous && hasTicketCode(ticket)) ??
    group.tickets.find(hasTicketCode) ?? group.tickets[0];
}
