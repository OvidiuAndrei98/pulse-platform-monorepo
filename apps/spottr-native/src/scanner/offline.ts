import { parseSnapshot, record, ticketCode, uuid, type Snapshot, type SyncBatch, type SyncResult, type ValidationEvent, type ValidationResult } from './data';
import { observeOperation, observeStorage } from '../diagnostics/handled';

export type OfflineScan = { clientScanId: string; snapshotId: string; deviceId: string; validationHash: string; scannedAt: string; ticketId: string; ticketType: string; status: 'pending' | 'synced' | 'conflict'; reason?:SyncResult['reason']; serverStatus?: SyncResult['status'] };
export type OfflineState = { version: 1; eventId: string; snapshot?: Snapshot; event?: ValidationEvent; revoked: boolean; scans: OfflineScan[]; online: Record<string, { ticketId: string; ticketType: string; validatedAt: string; rejection?: 'invalid' | 'revoked' }>; attempts: Record<string, true | string> };
export type OfflineResult = { status:'other_gate'; gate:number } | { status: 'accepted' | 'duplicate'; ticketType: string; ticketId: string } | { status: 'unknown' | 'expired' | 'unprepared' | 'revoked' | 'invalid' | 'uncertain' };
export type ScannerStorage = { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<void>; getAllKeys(): Promise<readonly string[]>; removeItem?(key: string): Promise<void> };
export type Exclusive = <T>(key: string, task: () => Promise<T>) => Promise<T>;
const PREFIX = 'spottr-native:scanner:v1:';
function scope(userId: string, eventId?: string) { if (!uuid.test(userId) || eventId !== undefined && !uuid.test(eventId)) throw new Error('INVALID_SCANNER_ID'); return PREFIX + userId.toLowerCase() + ':' + (eventId?.toLowerCase() ?? ''); }

/** Shared within one JS runtime. Browser storage additionally uses Web Locks. */
export function serialLock(): Exclusive {
  const tasks = new Map<string, Promise<unknown>>();
  return async (key, task) => {
    const prior = tasks.get(key) ?? Promise.resolve();
    const next = prior.catch(() => {}).then(task); tasks.set(key, next);
    try { return await next; } finally { if (tasks.get(key) === next) tasks.delete(key); }
  };
}
const sharedLock = serialLock();
export function createOfflineScanner(storage: ScannerStorage, randomUUID: () => string, now = Date.now, exclusive = sharedLock, digest?: (value:string)=>Promise<string>) {
  // Only the tail and pointers are rewritten on an admission. Full pages stay
  // immutable, including while a network sync is in flight in another tab.
  const pageSize = 32;
  type Page = { key: string; scans: OfflineScan[] };
  const pages = new Map<string, Page[]>();
  const discard = async (key: string) => {
    try { await storage.removeItem?.(key); } catch { /* unreachable after commit */ }
  };
  const active = new Map<string,{snapshot: Snapshot; byHash: Map<string,Snapshot['tickets'][number]>; byId: Map<string,string>}>();
  function index(key:string, snapshot: Snapshot) {
    const item = {snapshot, byHash:new Map(snapshot.tickets.map(t=>[t.validationHash,t])), byId:new Map(snapshot.tickets.map(t=>[t.ticketId,t.validationHash]))};
    active.set(key,item);
    return item;
  }
  async function fingerprint(hash:string) {
    if (!digest) throw new Error('OFFLINE_DIGEST_UNAVAILABLE');
    return ticketCode(await digest(ticketCode(hash)));
  }
  async function loadList(key:string,token:string,eventId:string) {
    const cached = active.get(key);
    if (cached?.snapshot.snapshotId===token) return cached.snapshot;
    const raw=await storage.getItem(key+':list:'+token);
    if (!raw) throw new Error('OFFLINE_STORAGE_CORRUPT');
    const snapshot=parseSnapshot(JSON.parse(raw),eventId);
    if (snapshot.snapshotId!==token) throw new Error('OFFLINE_STORAGE_CORRUPT');
    return index(key,snapshot).snapshot;
  }
  const syncing = new Map<string, Promise<SyncResult[]>>();
  const empty = (eventId: string): OfflineState => ({ version: 1, eventId, revoked: false, scans: [], online: {}, attempts: {} });
  const read = (userId: string, eventId: string) => observeStorage('scanner_storage', () => readStored(userId, eventId));
  async function readStored(userId: string, eventId: string): Promise<OfflineState> {
    const raw = await storage.getItem(scope(userId, eventId)); if (raw === null) return empty(eventId);
    // Never replace a corrupt journal with an empty one: that could admit a used ticket.
    const row = record(JSON.parse(raw));
    const key = scope(userId, eventId);
    if (row.version !== 1 || row.eventId !== eventId || !Array.isArray(row.scans) || typeof row.revoked !== 'boolean') throw new Error('OFFLINE_STORAGE_CORRUPT');
    record(row.online); record(row.attempts);
    if (typeof row.list==='string' && uuid.test(row.list)) row.snapshot=await loadList(scope(userId,eventId),row.list,eventId);
    else if (row.snapshot) parseSnapshot(row.snapshot, eventId);
    delete row.list;
    const refs = row.pages ?? [];
    if (!Array.isArray(refs) || new Set(refs).size !== refs.length) throw new Error('OFFLINE_STORAGE_CORRUPT');
    const loaded: Page[] = [];
    for (const [i, id] of refs.entries()) {
      if (typeof id !== 'string' || !uuid.test(id)) throw new Error('OFFLINE_STORAGE_CORRUPT');
      const cached = pages.get(key)?.[i];
      if (cached?.key === id) { loaded.push(cached); continue; }
      const data = await storage.getItem(key + ':page:' + id);
      if (!data) throw new Error('OFFLINE_STORAGE_CORRUPT');
      const scans = JSON.parse(data);
      if (!Array.isArray(scans) || scans.length !== pageSize) throw new Error('OFFLINE_STORAGE_CORRUPT');
      loaded.push({ key:id, scans });
    }
    const all = [...loaded.map(p => p.scans), row.scans];
    for (const group of all) for (const value of group) {
      const scan = record(value);
      if (typeof scan.clientScanId !== 'string' || !uuid.test(scan.clientScanId) || typeof scan.snapshotId !== 'string' || !uuid.test(scan.snapshotId) || typeof scan.deviceId !== 'string' || !uuid.test(scan.deviceId) || !['pending', 'synced', 'conflict'].includes(String(scan.status)) || !Number.isFinite(Date.parse(String(scan.scannedAt))) || typeof scan.ticketId !== 'string' || !uuid.test(scan.ticketId) || typeof scan.ticketType !== 'string') throw new Error('OFFLINE_STORAGE_CORRUPT');
      ticketCode(scan.validationHash);
    }
    pages.set(key, loaded);
    delete row.pages;
    row.scans = all.flat();
    return row as unknown as OfflineState;
  }
  async function write(userId:string,eventId:string,state:OfflineState) {
    const key = scope(userId,eventId);
    const prior = pages.get(key) ?? [];
    const next: Page[] = [];
    const staged: string[] = [];
    const data = state.snapshot?.formatVersion===3 ? {...state,snapshot:undefined,list:state.snapshot.snapshotId} : state;
    try {
      if (state.snapshot?.formatVersion === 3 || prior.length) {
        while ((next.length+1)*pageSize <= state.scans.length) {
          const offset = next.length*pageSize, previous = prior[next.length];
          if (previous?.scans.every((scan,i) => scan === state.scans[offset+i])) {
            next.push(previous);
            continue;
          }
          const page = { key:randomUUID(), scans:state.scans.slice(offset,offset+pageSize) };
          const slot = key + ':page:' + page.key;
          staged.push(slot);
          await storage.setItem(slot, JSON.stringify(page.scans));
          next.push(page);
        }
      }
      const payload = next.length ? { ...data, pages:next.map(p=>p.key), scans:state.scans.slice(next.length*pageSize) } : data;
      await observeStorage('scanner_storage', () => storage.setItem(key, JSON.stringify(payload)));
    } catch (error) {
      for (const slot of staged) await discard(slot);
      throw error;
    }
    pages.set(key, next);
    for (const [i,page] of prior.entries()) if (page !== next[i]) await discard(key + ':page:' + page.key);
  }
  async function deviceId() {
    return exclusive(PREFIX + 'device', async () => {
      const value = await observeStorage('scanner_storage', () => storage.getItem(PREFIX + 'device')); if (value && uuid.test(value)) return value;
      const created = randomUUID(); await observeStorage('scanner_storage', () => storage.setItem(PREFIX + 'device', created)); return created;
    });
  }
  async function state(userId: string, eventId: string) { return exclusive(scope(userId, eventId), () => read(userId, eventId)); }
  async function save(userId: string, snapshot: Snapshot, event: ValidationEvent) {
    const validated = parseSnapshot(snapshot, event.id);
    if (validated.formatVersion===3 && validated.deviceId!==await deviceId()) throw new Error('OFFLINE_DEVICE_MISMATCH');
    return exclusive(scope(userId, event.id), async () => {
      const current = await read(userId, event.id);
      if (current.scans.some(scan => scan.status === 'pending')) throw new Error('OFFLINE_SCANS_PENDING');
      if (Date.parse(validated.expiresAt) <= now()) throw new Error('OFFLINE_PACKAGE_EXPIRED');
        if (Date.parse(validated.generatedAt) > now()) throw new Error('OFFLINE_PACKAGE_NOT_YET_VALID');
        if (current.snapshot && Date.parse(current.snapshot.generatedAt) > Date.parse(validated.generatedAt))
          throw new Error('OFFLINE_PACKAGE_OUTDATED');
      // Write and verify the immutable list first. A failed replacement leaves
      // the previous pointer and pending journal untouched.
      if (validated.formatVersion===3) {
        const key=scope(userId,event.id),listKey=key+':list:'+validated.snapshotId;
        const raw=JSON.stringify(validated);
        await storage.setItem(listKey,raw);
        if (await storage.getItem(listKey)!==raw) throw new Error('OFFLINE_VERIFY_FAILED');
        index(key,validated);
      }
      // Retain the consumed-ticket ledger across package refreshes.
      await write(userId, event.id, { ...current, snapshot: validated, event, revoked: false });
      if (current.snapshot?.formatVersion === 3 && current.snapshot.snapshotId !== validated.snapshotId)
        await discard(scope(userId,event.id) + ':list:' + current.snapshot.snapshotId);
    });
  }
  async function scan(userId: string, eventId: string, value: string): Promise<OfflineResult> {
    const raw = ticketCode(value), device = await deviceId();
    return exclusive(scope(userId, eventId), async () => {
      const current = await read(userId, eventId);
      if (current.revoked) return { status: 'revoked' };
      const snapshot = current.snapshot;
      if (!snapshot) return { status: 'unprepared' };
      const time = now();
      if (time >= Date.parse(snapshot.expiresAt) || time < Date.parse(snapshot.generatedAt)) return { status: 'expired' };
      const scoped=snapshot.formatVersion===3;
      if (scoped && snapshot.deviceId!==device) return {status:'revoked'};
      const hash=scoped ? await fingerprint(raw) : raw;
      if (snapshot.gates) {
        const gate=1+parseInt(hash.slice(0,2),16)%snapshot.gates;
        if (gate!==snapshot.gate) return {status:'other_gate',gate};
      }
      // A stale local snapshot must keep a known rejection blocked. Earlier
      // journal versions treat every online record as already used.
      const online = current.online[hash] ?? current.online[raw];
      if (online?.rejection === 'invalid' || online?.rejection === 'revoked') return { status: online.rejection };
      const duplicate = current.scans.find(scan => scan.validationHash === hash || scan.validationHash===raw) ?? online;
      if (duplicate) return { status: 'duplicate', ticketType: duplicate.ticketType, ticketId: duplicate.ticketId };
      if (current.attempts[hash] || current.attempts[raw] ||
          Object.keys(current.attempts).some(key=>key.startsWith('manual:'))) return { status: 'uncertain' };
      const ticket = scoped ? active.get(scope(userId,eventId))?.byHash.get(hash) : snapshot.tickets.find(ticket => ticket.validationHash === hash);
      if (ticket && scoped && !ticket.windows?.some(w=>time>=Date.parse(w.startsAt) && time<Date.parse(w.endsAt))) return {status:'expired'};
      if (!ticket) return { status: 'unknown' };
      const scan: OfflineScan = { ticketId:ticket.ticketId, ticketType:ticket.ticketType, validationHash:hash, clientScanId: randomUUID(), snapshotId: snapshot.snapshotId, deviceId: device, scannedAt: new Date(time).toISOString(), status: 'pending' };
      current.scans.push(scan);
      // Acceptance is only returned after durable storage succeeds.
      await write(userId, eventId, current);
      return { status: 'accepted', ticketType: ticket.ticketType, ticketId: ticket.ticketId };
    });
  }
  async function rememberOnline(userId: string, eventId: string, hash: string | undefined, result: ValidationResult, attempt?: string) {
    return exclusive(scope(userId, eventId), async () => {
      const current = await read(userId, eventId);
      // Manual admissions never persist the typed secret. If this ticket is
      // in the device package, also block its QR from a second local entry.
      if (current.snapshot?.formatVersion===3) hash=hash ? await fingerprint(hash) : active.get(scope(userId,eventId))?.byId.get(result.ticketId);
      else hash ??= current.snapshot?.tickets.find(ticket => ticket.ticketId === result.ticketId)?.validationHash;
      if (attempt) delete current.attempts[attempt];
      if (!hash || !current.snapshot) {
        if (attempt) await write(userId,eventId,current);
        return;
      }
      if (result.reason==='too_early' || result.reason==='session_closed' || result.reason==='other_gate') {
        delete current.attempts[ticketCode(hash)]; await write(userId,eventId,current); return;
      }
      const rejection = result.status === 'invalid' || result.status === 'revoked' ? result.status : undefined;
      current.online[ticketCode(hash)] = { ticketId: result.ticketId, ticketType: result.ticketType, validatedAt: result.validatedAt, rejection };
      delete current.attempts[ticketCode(hash)];
      await write(userId, eventId, current);
    });
  }
  async function beginOnline(userId: string, eventId: string, value: string, attemptId?: string, manual = false) {
    return exclusive(scope(userId, eventId), async () => {
      const current = await read(userId,eventId);
      // Short codes cannot be resolved to a local QR until the server replies.
      // Retain a fingerprint and operation ID only, including after a restart.
      const key = manual ? 'manual:' + (digest ? await digest(value) : 'pending')
        : current.snapshot?.formatVersion === 3 || (!current.snapshot && digest) ? await fingerprint(value) : ticketCode(value);
      const saved = current.attempts[key];
      const id = typeof saved === 'string' && uuid.test(saved) ? saved : attemptId ?? randomUUID();
      current.attempts[key] = id;
      await write(userId,eventId,current);
      return { key, id };
    });
  }
  async function finishRejected(userId:string,eventId:string,attempt:{key:string;id:string}) {
    return exclusive(scope(userId,eventId), async () => {
      const current = await read(userId,eventId);
      if (current.attempts[attempt.key] !== attempt.id) return;
      delete current.attempts[attempt.key];
      await write(userId,eventId,current);
    });
  }
  async function revoke(userId: string, eventId: string) { return exclusive(scope(userId, eventId), async () => { const current = await read(userId, eventId); current.revoked = true; await write(userId, eventId, current); }); }
  async function remove(userId: string, eventId: string) {
    return exclusive(scope(userId, eventId), async () => {
      const current = await read(userId, eventId); if (current.scans.some(scan => scan.status === 'pending')) return false;
      // Delete the package, preserving durable deduplication/conflict history.
      const previous = current.snapshot, key = scope(userId,eventId);
      delete current.snapshot;
      await write(userId, eventId, current);
      active.delete(key);
      if (previous?.formatVersion === 3) await discard(key + ':list:' + previous.snapshotId);
      return true;
    });
  }
  async function storedEventIds(userId: string) {
    const prefix = scope(userId);
    const keys = await observeStorage('scanner_storage', () => storage.getAllKeys());
    return keys.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length)).filter(id => uuid.test(id));
  }
  // An expired or revoked gate can still have local entries waiting to sync.
  async function pendingCount(userId: string) {
    let count = 0;
    for (const eventId of await storedEventIds(userId)) {
      const current = await state(userId, eventId);
      for (const scan of current.scans) if (scan.status === 'pending') count++;
    }
    return count;
  }
  async function events(userId: string) {
    const result: ValidationEvent[] = [];
    for (const eventId of await storedEventIds(userId)) {
      const current = await state(userId, eventId), snapshot = current.snapshot;
      if (!snapshot || !current.event || current.revoked || Date.parse(snapshot.expiresAt) <= now() && !current.scans.some(scan => scan.status === 'pending')) continue;
      result.push(current.event);
    }
    return result.sort((a, b) => a.startTime.localeCompare(b.startTime));
  }
  function sync(userId: string, eventId: string, send: (batch: SyncBatch) => Promise<{ results: SyncResult[] }>) {
    const key = scope(userId, eventId), current = syncing.get(key); if (current) return current;
    const task = observeOperation('scanner_sync', async () => {
      const pending = (await state(userId, eventId)).scans.filter(scan => scan.status === 'pending');
      const groups = new Map<string, OfflineScan[]>();
      for (const scan of pending) { const key = scan.snapshotId + ':' + scan.deviceId; const group = groups.get(key) ?? []; group.push(scan); groups.set(key, group); }
      const all: SyncResult[] = [];
      for (const group of groups.values()) for (let offset = 0; offset < group.length; offset += 200) {
        const batch = group.slice(offset, offset + 200);
        const response = await send({ snapshotId: batch[0]!.snapshotId, deviceId: batch[0]!.deviceId, scans: batch.map(({ clientScanId, validationHash, scannedAt }) => ({ clientScanId, validationHash, scannedAt })) });
        const results = record(response).results;
        if (!Array.isArray(results) || results.length !== batch.length) throw new Error('INCOMPLETE_OFFLINE_SYNC');
        const expected = new Set(batch.map(scan => scan.clientScanId));
        for (const value of results) { const result = record(value); if (typeof result.clientScanId !== 'string' || !expected.delete(result.clientScanId) || !['accepted', 'already_validated', 'invalid', 'wrong_event'].includes(String(result.status))) throw new Error('INVALID_OFFLINE_SYNC'); }
        await exclusive(key, async () => {
          const current = await read(userId, eventId);
          const byId = new Map((results as SyncResult[]).map(result => [result.clientScanId, result]));
          current.scans = current.scans.map(scan => {
            const result = byId.get(scan.clientScanId);
            if (!result || scan.status !== 'pending') return scan;
            return { ...scan, status:result.status === 'accepted' ? 'synced' : 'conflict', serverStatus:result.status, reason:result.reason };
          });
          await write(userId, eventId, current);
        });
        all.push(...results as SyncResult[]);
      }
      return all;
    }).finally(() => syncing.delete(key));
    syncing.set(key, task); return task;
  }
  return { deviceId, state, save, scan, beginOnline, finishRejected, rememberOnline, revoke, remove, events, pendingCount, sync };
}
