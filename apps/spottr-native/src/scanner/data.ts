import { validGrantHours } from '@packages/app-core/studio/gateAccess';
import { manualEntryCode } from '@packages/app-core/tickets/wallet';
import type { createHttp } from '../data/http';
import type { components, operations } from '@packages/api-client/schema';
import { ApiError } from '../data/http';
import { observeOperation } from '../diagnostics/handled';

type AccessWindow = { accessStartsAt?: string; accessEndsAt?: string };
export type ValidationEvent = AccessWindow & { id: string; bannerUrl?: string; title: string; startTime: string; endTime: string; status: string; locationName: string; canManage: boolean };
export type ValidationResult = components['schemas']['TicketValidationResponse'] & { replayed?: boolean; gateLabel?: string; reason?: string };
export type Snapshot = components['schemas']['OfflineValidationSnapshotResponse'];
export type SyncResult = Pick<components['schemas']['OfflineTicketSyncResult'], 'clientScanId' | 'status' | 'reason'>;
export type SyncBatch = { snapshotId: string; deviceId: string; scans: { clientScanId: string; validationHash: string; scannedAt: string }[] };
export type Staff = Pick<components['schemas']['ValidationStaffResponse'], 'id' | 'username' | 'email' | 'online'>;
export type ScanScope = 'all' | 'mine';
export type HistoryScan = components['schemas']['ValidationScanHistoryItem'];
export type ScanHistoryPage = components['schemas']['ValidationScanHistoryResponse'];
export type RegistryPage = components['schemas']['TicketRegistryResponse'];
export type RegistryFilters = Omit<components['schemas']['TicketRegistryRequest'], 'query' | 'limit' | 'cursor'>;
export type HistoryFilters = Omit<
  NonNullable<operations['TicketValidationOperations_listValidationScans']['parameters']['query']>,
  'scope' | 'limit' | 'cursor'
>;

export const scannerTotalsKey = (userId?: string, eventId?: string) =>
  ['scanner-totals', userId, eventId] as const;

export function registryProblem(error: unknown, ro: boolean, totals = false) {
  const status = error instanceof ApiError ? error.status : undefined;
  if (status === 401 || status === 403)
    return { denied: true, title: ro ? "Nu ai acces la registrul acestei ediții." : "You don’t have access to this event’s ticket list." };
  if (status === 429)
    return { denied: false, title: ro ? "Prea multe cereri. Reîncearcă într-un minut." : "Too many requests. Try again in a minute." };
  if (isConnectivityError(error))
    return { denied: false, title: ro ? "Verifică conexiunea la internet." : "Check your internet connection." };
  if (status === 404 || status === 405 || status === 501 ||
      error instanceof ApiError && error.code === 'INVALID_RESPONSE' ||
      error instanceof Error && error.message.startsWith('INVALID_SCANNER_'))
    return { denied: false, title: totals
      ? ro ? "Totaluri indisponibile." : "Totals unavailable."
      : ro ? "Registrul nu este disponibil pentru această ediție." : "The ticket list is unavailable for this event." };
  return { denied: false, title: totals
    ? ro ? "Nu am putut încărca totalurile." : "Couldn't load totals."
    : ro ? "Nu am putut încărca biletele." : "Couldn't load tickets." };
}

function parseTotals(row: Record<string, unknown>) {
  const { totalTickets, totalScanned } = row;
  if (typeof totalTickets !== 'number' || typeof totalScanned !== 'number'
    || !Number.isSafeInteger(totalTickets) || !Number.isSafeInteger(totalScanned)
    || totalTickets < totalScanned || totalScanned < 0)
    throw new Error('INVALID_SCANNER_RESPONSE');
  return { totalTickets, totalScanned };
}
function entryMetadata(row: Record<string, unknown>): Pick<HistoryScan, 'ticketTypeId' | 'kind' | 'source'> {
  const { kind, source } = row;
  if ((kind !== undefined && kind !== 'ticket' && kind !== 'invitation') ||
      (source !== undefined && source !== 'online' && source !== 'offline')) {
    throw new Error('INVALID_SCANNER_RESPONSE');
  }
  return { kind, source, ticketTypeId: row.ticketTypeId == null ? undefined : id(row.ticketTypeId) };
}
function parseGates(value: unknown) {
  if (value === undefined) return {};
  if (!Array.isArray(value)) throw new Error('INVALID_SCANNER_RESPONSE');
  return { gates: value.map(item => {
    const gate = record(item);
    return { id: id(gate.id), name: string(gate.name) };
  }) };
}
export function parseRegistry(value: unknown): RegistryPage {
  const row = record(value);
  const { tickets, matchedTickets, ticketTypes } = row;
  if (!Array.isArray(tickets) || tickets.length > 100) throw new Error('INVALID_SCANNER_RESPONSE');
  if (ticketTypes !== undefined && !Array.isArray(ticketTypes)) throw new Error('INVALID_SCANNER_RESPONSE');
  const totals = parseTotals(row);
  if (matchedTickets !== undefined && (typeof matchedTickets !== 'number' || !Number.isSafeInteger(matchedTickets) ||
      matchedTickets < tickets.length || matchedTickets > totals.totalTickets)) throw new Error('INVALID_SCANNER_RESPONSE');
  return { ...totals, ...parseGates(row.gates), matchedTickets, nextCursor: row.nextCursor ? id(row.nextCursor) : undefined,
    ticketTypes: ticketTypes?.map(item => {
      const type = record(item);
      return { id: id(type.id), name: string(type.name) };
    }),
    tickets: tickets.map(item => {
      const ticket = record(item);
      return { ...entryMetadata(ticket), ticketId: id(ticket.ticketId), holder: string(ticket.holder), ticketType: string(ticket.ticketType),
        validatedAt: ticket.validatedAt ? date(ticket.validatedAt) : undefined };
    }) };
}
export type ScannerAccess = { id: string; label: string; startsAt: string; endsAt: string; revokedAt?: string };
export type QuickSession = AccessWindow & { sessionToken: string; label: string; eventTitle: string; locationName: string; expiresAt: string };
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('INVALID_SCANNER_RESPONSE'); return value as Record<string, unknown>; }
function id(value: unknown): string { if (typeof value !== 'string' || !uuid.test(value)) throw new Error('INVALID_SCANNER_ID'); return value.toLowerCase(); }
function string(value: unknown): string { if (typeof value !== 'string') throw new Error('INVALID_SCANNER_RESPONSE'); return value; }
function date(value: unknown): string { const result = string(value); if (!Number.isFinite(Date.parse(result))) throw new Error('INVALID_SCANNER_DATE'); return result; }
export function ticketCode(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/i.test(value.trim())) throw new Error('INVALID_TICKET_CODE');
  return value.trim().toLowerCase();
}
function accessWindow(row: Record<string, unknown>): AccessWindow {
  return {
    ...(row.accessStartsAt != null && { accessStartsAt: date(row.accessStartsAt) }),
    ...(row.accessEndsAt != null && { accessEndsAt: date(row.accessEndsAt) }),
  };
}
export function parseEvent(value: unknown): ValidationEvent {
  const row = record(value); return { ...accessWindow(row), id: id(row.id), ...(row.bannerUrl ? { bannerUrl: string(row.bannerUrl) } : {}), title: string(row.title), startTime: date(row.startTime), endTime: date(row.endTime), status: string(row.status), locationName: string(row.locationName), canManage: row.canManage === true };
}
/** The server's live-event list excludes ended events, including unsynced ones.
 * Local entries are already filtered by the durable store: an expired package
 * is returned only while it still has pending admissions. Absence from a live
 * list is not evidence of revoked scanner permission.
 */
export function mergeValidationEvents(remote: readonly ValidationEvent[], prepared: readonly ValidationEvent[]): ValidationEvent[] {
  const events = new Map(prepared.map(event => [event.id, { ...event, canManage: false }]));
  for (const event of remote) events.set(event.id, event);
  return [...events.values()].sort((a, b) => b.startTime.localeCompare(a.startTime));
}
export function parseSnapshot(value: unknown, eventId: string): Snapshot {
  const row = record(value); if (id(row.eventId) !== id(eventId) || !Array.isArray(row.tickets) || row.ticketCount !== row.tickets.length) throw new Error('INVALID_OFFLINE_PACKAGE');
  if (row.formatVersion != null && row.formatVersion !== 3) throw new Error('INVALID_OFFLINE_VERSION');
  const bound = row.formatVersion === 3;
  const gate = Number(row.gate), gates = Number(row.gates);
  if ((row.gate != null || row.gates != null) && (!bound || !Number.isInteger(gate) || !Number.isInteger(gates) || gate < 1 || gates < 2 || gates > 16 || gate > gates)) throw new Error('INVALID_PARTITION');
  const tickets = row.tickets.map((value): Snapshot['tickets'][number] => {
    const ticket = record(value);
    const basic = { ticketId: id(ticket.ticketId), validationHash: ticketCode(ticket.validationHash), ticketType: string(ticket.ticketType) };
    if (!bound) return basic;
    if ((ticket.kind !== 'ticket' && ticket.kind !== 'invitation') || !Array.isArray(ticket.windows) || !ticket.windows.length) throw new Error('INVALID_OFFLINE_PACKAGE');
    return { ...basic, kind: ticket.kind, windows: ticket.windows.map(value => {
      const window = record(value), startsAt = date(window.startsAt), endsAt = date(window.endsAt);
      if (Date.parse(startsAt) >= Date.parse(endsAt)) throw new Error('INVALID_OFFLINE_WINDOW');
      return { startsAt, endsAt };
    }) };
  });
  if (new Set(tickets.map(ticket => ticket.validationHash)).size !== tickets.length) throw new Error('INVALID_OFFLINE_PACKAGE');
  const generatedAt = date(row.generatedAt), expiresAt = date(row.expiresAt);
  if (Date.parse(generatedAt) >= Date.parse(expiresAt)) throw new Error('INVALID_OFFLINE_PACKAGE');
  return { ...(bound && { formatVersion: 3, deviceId: id(row.deviceId) }), ...(gate && {gate, gates}), snapshotId: id(row.snapshotId), eventId: id(row.eventId), eventTitle: string(row.eventTitle), generatedAt, expiresAt, ticketCount: tickets.length, tickets };
}
export function parseValidation(value: unknown): ValidationResult {
  const row = record(value);
  if (row.status !== 'valid' && row.status !== 'already_validated' && row.status !== 'revoked' && row.status !== 'invalid') throw new Error('INVALID_SCANNER_RESPONSE');
  if ((row.status === 'invalid' || row.status === 'revoked') && row.reason != null) {
    return { status: row.status, reason: string(row.reason), ticketId: '', ticketType: '', eventTitle: '', validatedAt: '',
      ...(row.gateLabel != null && { gateLabel: string(row.gateLabel) }), ...(row.replayed === true && {replayed:true}) };
  }
  // Invitations from earlier servers omit eventTitle.
  const invitation = typeof row.invitationLabel === 'string' && typeof row.eventId === 'string' && uuid.test(row.eventId);
  return {
    ...(row.replayed === true && {replayed:true}),
    ...(row.gateLabel != null && {gateLabel:string(row.gateLabel)}),
    ...(row.reason != null && {reason:string(row.reason)}),
    status: row.status, ticketId: id(row.ticketId), ticketType: string(row.ticketType), eventTitle: invitation && row.eventTitle === undefined ? '' : string(row.eventTitle), validatedAt: date(row.validatedAt), ...(row.holder ? {holder: string(row.holder)} : {}), invitationLabel: invitation ? row.invitationLabel as string : undefined };
}
export function parseQuickSession(value: unknown): QuickSession {
  const row = record(value), sessionToken = string(row.sessionToken); if (sessionToken.length < 20) throw new Error('INVALID_SCANNER_RESPONSE');
  return { ...accessWindow(row), sessionToken, label: string(row.label), eventTitle: string(row.eventTitle), locationName: string(row.locationName), expiresAt: date(row.expiresAt) };
}
export function isConnectivityError(error: unknown) {
  return error instanceof TypeError || error instanceof ApiError && error.status === 0 && error.code !== 'INVALID_RESPONSE' ||
    error instanceof Error && /^(Network request failed|Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.)$/i.test(error.message);
}
export function parseScanHistory(value: unknown): ScanHistoryPage {
  const row = record(value);
  if (!Number.isSafeInteger(row.totalScans) || (row.totalScans as number) < 0 || !Array.isArray(row.scans) || row.scans.length > 100) throw new Error('INVALID_SCANNER_RESPONSE');
  const nextCursor = row.nextCursor == null ? undefined : string(row.nextCursor);
  if (nextCursor !== undefined && (!nextCursor.length || nextCursor.length > 256 || !/^[\w-]+$/.test(nextCursor))) throw new Error('INVALID_SCANNER_RESPONSE');
  return { ...parseGates(row.gates), ...(typeof row.archived === 'boolean' ? { archived: row.archived } : {}),
    totalScans: row.totalScans as number, nextCursor, scans: row.scans.map(value => {
    const scan = record(value), actor = record(scan.scannedBy);
    if (!['user', 'access', 'unknown'].includes(String(actor.kind))) throw new Error('INVALID_SCANNER_RESPONSE');
    return { ...entryMetadata(scan), ticketId: id(scan.ticketId), ticketType: string(scan.ticketType), validatedAt: date(scan.validatedAt), scannedBy: {
      userId: actor.userId == null ? undefined : id(actor.userId), scannerAccessId: actor.scannerAccessId == null ? undefined : id(actor.scannerAccessId),
      name: string(actor.name), kind: actor.kind as HistoryScan['scannedBy']['kind'],
    } };
  }) };
}
export function createScannerApi(request: ReturnType<typeof createHttp>) {
  const path = (eventId: string) => '/dashboard/ticket-validation/events/' + id(eventId);
  return {
    events: (token: string, signal?: AbortSignal) => observeOperation('scanner_events', async () => { const rows = await request<unknown>('/dashboard/ticket-validation/events', { token, signal }); if (rows === null) return []; if (!Array.isArray(rows)) throw new Error('INVALID_SCANNER_RESPONSE'); return rows.map(parseEvent); }),
    validate: (eventId: string, hash: string, token: string, attemptId?: string) => observeOperation('scanner_validate', async () => parseValidation(await request(path(eventId) + '/tickets/validate', { method: 'POST', body: { validationHash: ticketCode(hash), attemptId }, token }))),
    validateManual: (eventId: string, code: string, token: string, attemptId?: string) => observeOperation('scanner_validate', async () => parseValidation(await request(path(eventId) + '/tickets/validate-code', { method: 'POST', body: { code, attemptId }, token }))),
    totals: (eventId: string, token: string, signal?: AbortSignal) => observeOperation('scanner_events', async () => {
      // Older API builds ignore the query flag. Keep the one-row fallback.
      return parseTotals(record(await request(path(eventId) + '/tickets/search?totalsOnly=true', {
        method: 'POST', body: { limit: 1 }, token, signal,
      })));
    }),
    registry: async (eventId: string, token: string, query = '', cursor?: string, signal?: AbortSignal, limit = 30, filters: RegistryFilters = {}, admissionOrder = false) =>
      observeOperation('scanner_events', async () => parseRegistry(await request(path(eventId) + '/tickets/search' + (admissionOrder ? '?order=admission' : ''), {
        method: 'POST', body: { ...filters, query, cursor, limit }, token, signal,
      }))),
    snapshot: (eventId: string, token: string, deviceId?: string, partition?: {gate:number;gates:number}) => observeOperation('scanner_prepare', async () => {
      const binding = deviceId ? '?version=3&deviceId=' + id(deviceId) + (partition ? '&gate=' + partition.gate + '&gates=' + partition.gates : '') : '';
      const result = parseSnapshot(await request(path(eventId) + '/offline-snapshot' + binding, { method: 'POST', token }), eventId);
      if (deviceId && (result.deviceId !== deviceId || result.gate !== partition?.gate || result.gates !== partition?.gates)) throw new Error('INVALID_OFFLINE_BINDING');
      return result;
    }),
    sync: (eventId: string, body: SyncBatch, token: string) => request<{ results: SyncResult[] }>(path(eventId) + '/offline-sync', { method: 'POST', token, body }),
    history: async (eventId: string, token: string) => {
      const row = record(await request(path(eventId) + '/my-scans', { token }));
      if (!Number.isInteger(row.totalScans) || (row.totalScans as number) < 0 || !Array.isArray(row.scans)) throw new Error('INVALID_SCANNER_RESPONSE');
      return { totalScans: row.totalScans as number, scans: row.scans.map(value => { const row = record(value); return { ticketId: id(row.ticketId), ticketType: string(row.ticketType), validatedAt: date(row.validatedAt) }; }) };
    },
    historyPage: async (eventId: string, token: string, scope: ScanScope, cursor?: string, signal?: AbortSignal, filters: HistoryFilters = {}) => {
      if (!['all', 'mine'].includes(scope) || cursor !== undefined && (!/^[\w-]+$/.test(cursor) || cursor.length > 256)) throw new Error('INVALID_SCANNER_HISTORY_PAGE');
      const params = new URLSearchParams({ scope, limit: '30' });
      if (cursor) params.set('cursor', cursor);
      if (filters.ticketTypeId) params.set('ticketTypeId', id(filters.ticketTypeId));
      if (filters.kind) params.set('kind', filters.kind);
      if (filters.source) params.set('source', filters.source);
      if (filters.from) params.set('from', date(filters.from));
      if (filters.until) params.set('until', date(filters.until));
      if (filters.gateId) params.set('gateId', filters.gateId === 'unassigned' ? filters.gateId : id(filters.gateId));
      if (filters.midnight) params.set('midnight', filters.midnight);
      return parseScanHistory(await request(path(eventId) + '/scans?' + params.toString(), { token, signal }));
    },
    staff: async (eventId: string, token: string, signal?: AbortSignal): Promise<Staff[]> => {
      const rows = await request<unknown>(path(eventId) + '/staff', { token, signal });
      if (rows === null) return [];
      if (!Array.isArray(rows)) throw new Error('INVALID_SCANNER_RESPONSE');
      return rows.map(value => {
        const row = record(value);
        return {
          id: id(row.id), username: string(row.username), email: string(row.email),
          ...(typeof row.online === 'boolean' ? { online: row.online } : {}),
        };
      });
    },
    addStaff: (eventId: string, email: string, token: string) => { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || email.length > 254) throw new Error('INVALID_EMAIL'); return request(path(eventId) + '/staff', { method: 'POST', body: { email: email.trim() }, token }); },
    removeStaff: (eventId: string, userId: string, token: string) => request(path(eventId) + '/staff/' + id(userId), { method: 'DELETE', token }),
    accesses: async (eventId: string, token: string): Promise<ScannerAccess[]> => { const rows = await request<unknown>(path(eventId) + '/quick-access', { token }); if (rows === null) return []; if (!Array.isArray(rows)) throw new Error('INVALID_SCANNER_RESPONSE'); return rows.map(value => { const row = record(value); return { id: id(row.id), label: string(row.label), startsAt: date(row.startsAt), endsAt: date(row.endsAt), revokedAt: row.revokedAt ? date(row.revokedAt) : undefined }; }); },
    createAccess: async (event: ValidationEvent, label: string, startsAt: string, endsAt: string, token: string) => {
      const start = Date.parse(startsAt), end = Date.parse(endsAt);
      if (!label.trim() || label.trim().length > 100 || !validGrantHours(event, startsAt, endsAt)) throw new Error('INVALID_SCANNER_INTERVAL');
      const row = record(await request(path(event.id) + '/quick-access', { method: 'POST', token, body: { label: label.trim(), startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() } }));
      return { url: string(row.url) };
    },
    revokeAccess: (eventId: string, accessId: string, token: string) => request(path(eventId) + '/quick-access/' + id(accessId), { method: 'DELETE', token }),
    quickSession: async (value: string) => { if (!/^[a-zA-Z0-9_-]{64}$/.test(value)) throw new Error('INVALID_SCANNER_LINK'); return parseQuickSession(await request('/ticket-validation/quick-access/session', { method: 'POST', body: { token: value }, token: null, expireSession: false })); },
    quickValidate: (session: QuickSession, value: string, now = Date.now(), attemptId?: string, source: 'camera' | 'manual' = 'camera') =>
      observeOperation('scanner_validate', async () => {
        if (Date.parse(session.expiresAt) <= now) throw new ApiError(401, 'SCANNER_EXPIRED');
        const code = source === 'manual' && manualEntryCode(value);
        return parseValidation(await request('/ticket-validation/quick-access/' + (code ? 'validate-code' : 'validate'), {
          method: 'POST', token: session.sessionToken, expireSession: false,
          body: code ? { code, attemptId } : { validationHash: ticketCode(value), attemptId },
        }));
      }),
  };
}
