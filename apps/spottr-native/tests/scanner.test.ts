import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttp, ApiError } from '../src/data/http';
import { createScannerApi, mergeValidationEvents, parseSnapshot, parseValidation, ticketCode, type Snapshot, type ValidationEvent } from '../src/scanner/data';
import { createOfflineScanner, serialLock, type ScannerStorage } from '../src/scanner/offline';
import { AdmissionGate, admitTicket, isWrongEdition } from '../src/scanner/admission';
import { scannerOutcome } from '@packages/app-core/tickets/scanner';
import { scannerFrameSize, insideScannerFrame, singleCandidate } from '../src/scanner/cameraFrame';
import { manualEntryCode, walletDisplayCode } from '@packages/app-core/tickets/wallet';
import { parseRegistry, registryProblem, scannerTotalsKey } from '../src/scanner/data';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const hash = (value: number) => value.toString(16).padStart(64, '0');
const time = Date.parse('2026-10-10T18:00:00Z'), user = id(1), eventId = id(2);
const event: ValidationEvent = { id: eventId, title: 'After Dark', startTime: '2026-10-10T16:00:00Z', endTime: '2026-10-11T02:00:00Z', status: 'published', locationName: 'Club', canManage: true };
function snapshot(count = 3): Snapshot { return { snapshotId: id(3), eventId, eventTitle: 'After Dark', generatedAt: '2026-10-10T15:00:00Z', expiresAt: event.endTime, ticketCount: count, tickets: Array.from({ length: count }, (_, index) => ({ ticketId: id(1000 + index), ticketType: 'General', validationHash: hash(index + 1) })) }; }
function fixture() {
  let next = 10, now = time, fail = false;
  const memory = new Map<string, string>();
  const storage: ScannerStorage = { getItem: async key => memory.get(key) ?? null, setItem: async (key, value) => { if (fail) throw new Error('DISK_FULL'); memory.set(key, value); }, getAllKeys: async () => [...memory.keys()] };
  const store = createOfflineScanner(storage, () => id(next++), () => now, serialLock());
  return { store, memory, storage, setTime: (value: number) => { now = value; }, failWrites: (value: boolean) => { fail = value; } };
}

test('staff presence preserves false and treats omitted or invalid values as unknown', async () => {
  const rows = [true, false, undefined, 'false'].map((online, index) => ({
    id: id(10 + index), username: 'QA', email: 'qa@example.test', online,
  }));
  const api = createScannerApi(createHttp('https://mock/api/v1', async () => Response.json(rows)));
  const staff = await api.staff(eventId, 'test');
  assert.deepEqual(staff.map(row => row.online), [true, false, undefined, undefined]);
});

test('sign out checks all local journals for this account even after gate revocation', async () => {
  const {store, setTime, memory} = fixture();
  await store.save(user, snapshot(), event);
  await store.scan(user, eventId, hash(1));
  await store.scan(user, eventId, hash(2));
  await store.revoke(user, eventId);
  setTime(Date.parse(event.endTime) + 1);
  assert.deepEqual(await store.events(user), []);
  assert.equal(await store.pendingCount(user), 2);
  assert.equal(await store.pendingCount(id(8)), 0);
  const journal = [...memory.keys()].find(key => key.endsWith(eventId))!;
  memory.set(journal, '{}');
  await assert.rejects(store.pendingCount(user), /OFFLINE_STORAGE_CORRUPT/);
  assert.equal(await store.pendingCount(id(8)), 0);
});

test('a clock-skewed or out-of-order refresh cannot replace a working offline package', async () => {
  const {store} = fixture();
  const valid = snapshot();
  await store.save(user, valid, event);
  for (const generatedAt of ['2026-10-10T12:00:00Z', '2026-10-10T19:00:00Z']) {
    await assert.rejects(store.save(user, {...snapshot(1), snapshotId:id(7), generatedAt}, event), /OFFLINE_PACKAGE/);
    assert.deepEqual((await store.state(user, eventId)).snapshot, valid);
  }
  assert.equal((await store.scan(user, eventId, hash(3))).status, 'accepted');
});

test('manual credential is online only, displayed in short groups and never persisted by the scanner', async () => {
  const {store,memory} = fixture();
  await store.save(user,snapshot(),event);
  const code = '2ABC6754GYTR';
  const ticket = {id:id(1000),eventId,ticketTypeName:'General',startTime:event.startTime,endTime:event.endTime,isValidated:false,validationHash:hash(1),manualCode:code};
  assert.equal(walletDisplayCode(ticket,'active'),'2ABC 6754 GYTR');
  assert.equal(walletDisplayCode(ticket,'used'),ticket.id);
  assert.equal(walletDisplayCode({...ticket,manualCode:undefined},'active'),ticket.id);
  assert.equal(manualEntryCode('2abc-6754 gytr'),code);
  assert.equal(manualEntryCode('ABCDEFGH123I'),undefined);
  let admitted = 0;
  const options = {userId:user, eventId, hash:code, store, sync:async()=>[], validate:async()=>{throw new Error('QR path reached')},
    validateManual: async (value:string) => {
      assert.equal(value,code);
      admitted++;
      return { status:'valid' as const,ticketId:ticket.id,ticketType:'General',eventTitle:event.title,validatedAt:event.startTime };
    }};
  await assert.rejects(admitTicket({...options,offline:true}),/MANUAL_ONLINE_ONLY/);
  assert.equal(admitted,0);
  assert.equal((await admitTicket({...options,offline:false})).status,'valid');
  assert.equal((await store.scan(user,eventId,hash(1))).status,'duplicate');
  assert.ok(!JSON.stringify([...memory.values()]).includes(code));
});

test('eligible counts are isolated by account and edition, including a confirmed zero', async () => {
  assert.notDeepEqual(scannerTotalsKey(user, eventId), scannerTotalsKey(id(3), eventId));
  assert.notDeepEqual(scannerTotalsKey(user, eventId), scannerTotalsKey(user, id(3)));
  const counts = { totalScanned: 0, totalTickets: 0 };
  let response: unknown = counts;
  const requests: {url: string; method?: string; body: unknown}[] = [];
  const api = createScannerApi(createHttp('https://mock/api/v1', async (input, init) => {
    requests.push({url: String(input), method: init?.method, body: JSON.parse(String(init?.body))});
    return Response.json(response);
  }));
  assert.deepEqual(await api.totals(eventId, 'fixture'), counts);
  const base = 'https://mock/api/v1/dashboard/ticket-validation/events/' + eventId + '/tickets/search';
  assert.deepEqual(requests[0], {url: base + '?totalsOnly=true', method: 'POST', body: {limit: 1}});
  await assert.rejects(api.registry(eventId, 'fixture'), /INVALID_SCANNER_RESPONSE/);
  response = {...counts, tickets: []};
  assert.deepEqual((await api.registry(eventId, 'fixture', 'Alex')).tickets, []);
  assert.deepEqual(requests.at(-1), {url: base, method: 'POST', body: {query: 'Alex', limit: 30}});
  response = {totalScanned: 2, totalTickets: 1};
  await assert.rejects(api.totals(eventId, 'fixture'), /INVALID_SCANNER_RESPONSE/);
});

test('registry distinguishes denied, unavailable, offline and failed reads', () => {
  for (const ro of [true, false]) {
    const problems = [403, 404, 0, 503].map(status => registryProblem(new ApiError(status, 'TEST'), ro));
    assert.deepEqual(problems.map(p => p.denied), [true, false, false, false]);
    assert.equal(new Set(problems.map(p => p.title)).size, 4);
    assert.notEqual(registryProblem(new ApiError(404, 'TEST'), ro, true).title, problems[1]?.title);
  }
});

test('roster rejects invalid totals and drops any unexpected credential fields', () => {
  const page = {totalScanned:1,totalTickets:1,tickets:[{ticketId:id(10),ticketType:'General',holder:'Alex P.',validationHash:hash(5),manualCode:'123456789012'}]};
  assert.throws(()=>parseRegistry({...page,totalScanned:2}));
  assert.throws(() => parseRegistry({ ...page, ticketTypes: "invalid" }));
  assert.throws(() => parseRegistry({ ...page, ticketTypes: [{ id: "invalid", name: "General" }] }));
  assert.equal(parseRegistry(page).ticketTypes, undefined);
  assert.deepEqual(parseRegistry({ ...page, tickets: [], matchedTickets: 0,
    ticketTypes: [{ id: id(8), name: "General", price: 600, validationHash: hash(4) }] }).ticketTypes,
    [{ id: id(8), name: "General" }]);
  const row = parseRegistry(page).tickets[0]!;
  assert.equal(row.holder,'Alex P.');
  assert.ok(!('validationHash' in row) && !('manualCode' in row));
});
const accepted = (batch: { scans: { clientScanId: string }[] }) => Promise.resolve({ results: batch.scans.map(scan => ({ clientScanId: scan.clientScanId, status: 'accepted' as const })) });

test('scanner rejects invalid ticket codes, snapshots and unknown validation statuses', () => {
  for (const value of [null, undefined, '', ' ', 'https://example.com', 'a'.repeat(63), 'z'.repeat(64)]) assert.throws(() => ticketCode(value));
  assert.equal(ticketCode(' ' + 'A'.repeat(64) + '\n'), 'a'.repeat(64));
  for (const value of [null, {}, snapshot(-1), { ...snapshot(), eventId: id(4) }, { ...snapshot(), ticketCount: 5 }, { ...snapshot(), tickets: [snapshot().tickets[0], snapshot().tickets[0]], ticketCount: 2 }, { ...snapshot(), expiresAt: 'invalid' }, { ...snapshot(), expiresAt: snapshot().generatedAt }]) assert.throws(() => parseSnapshot(value, eventId));
  assert.throws(() => parseValidation({ status: 'accepted' }));
  assert.equal(parseSnapshot(snapshot(0), eventId).ticketCount, 0);
});
test('existing invitation response is recognized after consumption and revoked invitations never show accepted', () => {
  const invitation = { ticketId: id(1000), eventId, ticketType: 'VIP', invitationLabel: 'Guest list', validatedAt: new Date(time).toISOString() };
  assert.equal(parseValidation({ ...invitation, status: 'valid' }).status, 'valid');
  assert.equal(parseValidation({ ...invitation, status: 'revoked' }).status, 'revoked');
  assert.equal(parseValidation({ ...invitation, status: 'valid' }).invitationLabel, 'Guest list');
  assert.throws(() => parseValidation({ ...invitation, eventId: undefined, status: 'valid' }));
});
test('a refused invitation remains refused with an old offline package, including after restart', async () => {
  for (const status of ['invalid', 'revoked'] as const) {
    const f = fixture();
    await f.store.save(user, snapshot(), event);
    const result = parseValidation({ ticketId: id(1000), eventId, eventTitle: event.title, status,
      ticketType: 'VIP', invitationLabel: 'Guest list', validatedAt: '0001-01-01T00:00:00Z' });
    assert.equal(result.status, status);
    await f.store.rememberOnline(user, eventId, hash(1), result);
    const restarted = createOfflineScanner(f.storage, () => id(92), () => time);
    assert.equal((await restarted.scan(user, eventId, hash(1))).status, status);
    assert.equal((await restarted.state(user, eventId)).scans.length, 0);
  }
});
test('wrong edition is distinct from unknown QR and authorization failures', async () => {
  const api = createScannerApi(createHttp('https://mock/api/v1', async () =>
    new Response(JSON.stringify({ error: 'Rejected', code: 'TICKET_WRONG_EVENT' }), { status: 404 })));
  await assert.rejects(api.validate(eventId, hash(1), 'fixture'), isWrongEdition);
  assert.equal(isWrongEdition(new ApiError(403, 'TICKET_WRONG_EVENT')), false);
  assert.equal(isWrongEdition(new ApiError(404, 'UNKNOWN')), false);
  for (const ro of [true, false]) {
    const outcome = scannerOutcome('wrong_event', ro);
    assert.equal(outcome.icon, 'error');
    assert.notEqual(outcome.title, scannerOutcome('invalid', ro).title);
  }
});
test('100 concurrent scans on one device durably accept exactly once, including after restart', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event);
  const results = await Promise.all(Array.from({ length: 100 }, () => f.store.scan(user, eventId, hash(1))));
  assert.equal(results.filter(result => result.status === 'accepted').length, 1);
  assert.equal(results.filter(result => result.status === 'duplicate').length, 99);
  const restarted = createOfflineScanner(f.storage, () => id(999), () => time);
  assert.equal((await restarted.scan(user, eventId, hash(1))).status, 'duplicate');
  assert.equal((await f.store.state(user, eventId)).scans.length, 1);
});
test('empty, unprepared, wrong package and expired scans never admit', async () => {
  const f = fixture(); assert.equal((await f.store.scan(user, eventId, hash(1))).status, 'unprepared');
  await f.store.save(user, snapshot(), event);
  assert.equal((await f.store.scan(user, eventId, hash(100))).status, 'unknown');
  f.setTime(Date.parse(event.endTime)); assert.equal((await f.store.scan(user, eventId, hash(1))).status, 'expired');
  f.setTime(Date.parse(snapshot().generatedAt) - 1); assert.equal((await f.store.scan(user, eventId, hash(1))).status, 'expired');
});
test('expiry, package replacement and removal retain pending admissions, then permit sync after event ends', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); await f.store.scan(user, eventId, hash(1));
  assert.equal(await f.store.remove(user, eventId), false);
  await assert.rejects(f.store.save(user, { ...snapshot(), snapshotId: id(4) }, event), /OFFLINE_SCANS_PENDING/);
  f.setTime(Date.parse(event.endTime) + 86400000);
  assert.equal((await f.store.events(user)).length, 1);
  const results = await f.store.sync(user, eventId, accepted); assert.equal(results.length, 1);
  assert.equal((await f.store.state(user, eventId)).scans[0]!.status, 'synced');
  assert.equal((await f.store.events(user)).length, 0); assert.equal(await f.store.remove(user, eventId), true);
  assert.equal((await f.store.state(user, eventId)).scans.length, 1);
});

test('an empty live-event response keeps ended pending admissions reachable until synchronized', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); await f.store.scan(user, eventId, hash(1));
  f.setTime(Date.parse(event.endTime) + 1000);
  // This is the real server contract: ListValidationEvents excludes ended events.
  const remote: ValidationEvent[] = [];
  const visible = mergeValidationEvents(remote, await f.store.events(user));
  assert.deepEqual(visible.map(row => row.id), [eventId]);
  assert.equal((await f.store.state(user, eventId)).revoked, false);
  assert.equal((await f.store.scan(user, eventId, hash(2))).status, 'expired');
  await f.store.sync(user, visible[0]!.id, accepted);
  assert.equal((await f.store.state(user, eventId)).scans[0]!.status, 'synced');
  assert.deepEqual(mergeValidationEvents(remote, await f.store.events(user)), []);
});

test('validation event merge deduplicates packages and prefers current server metadata', () => {
  const remote = { ...event, title: 'Updated venue event', canManage: false };
  const stored = { ...event }, remoteRows = [remote], localRows = [stored];
  assert.deepEqual(mergeValidationEvents(remoteRows, localRows), [remote]);
  assert.equal(localRows[0]!.title, event.title);
  assert.deepEqual(mergeValidationEvents([], []), []);
});
test('sync chunks at 200, retains partial progress and retries identical scan IDs', async () => {
  const f = fixture(); await f.store.save(user, snapshot(401), event);
  await Promise.all(Array.from({ length: 401 }, (_, i) => f.store.scan(user, eventId, hash(i + 1))));
  const sizes: number[] = [], failedIds: string[] = [];
  await assert.rejects(f.store.sync(user, eventId, async batch => { sizes.push(batch.scans.length); if (sizes.length === 2) { failedIds.push(...batch.scans.map(scan => scan.clientScanId)); throw new Error('NETWORK'); } return accepted(batch); }), /NETWORK/);
  assert.deepEqual(sizes, [200, 200]);
  const partial = await f.store.state(user, eventId); assert.equal(partial.scans.filter(scan => scan.status === 'synced').length, 200);
  const retried: string[] = [], retrySizes: number[] = [];
  await f.store.sync(user, eventId, async batch => { retrySizes.push(batch.scans.length); retried.push(...batch.scans.map(scan => scan.clientScanId)); return accepted(batch); });
  assert.deepEqual(retrySizes, [200, 1]); assert.deepEqual(retried.slice(0, 200), failedIds);
});
test('concurrent synchronization is single flight; new scans are retained for next batch', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); await f.store.scan(user, eventId, hash(1));
  let release!: () => void; const pause = new Promise<void>(resolve => { release = resolve; }); let calls = 0;
  const send = async (batch: Parameters<typeof accepted>[0]) => { calls++; await pause; return accepted(batch); };
  const first = f.store.sync(user, eventId, send), second = f.store.sync(user, eventId, send); assert.equal(first, second);
  await f.store.scan(user, eventId, hash(2)); release(); await first;
  assert.equal(calls, 1); assert.equal((await f.store.state(user, eventId)).scans.filter(scan => scan.status === 'pending').length, 1);
});
test('malformed sync cannot acknowledge missing, unrelated or duplicate scans; conflicts remain visible', async () => {
  for (const kind of ['missing', 'foreign', 'invalid']) {
    const f = fixture(); await f.store.save(user, snapshot(), event); await f.store.scan(user, eventId, hash(1));
    await assert.rejects(f.store.sync(user, eventId, async batch => ({ results: kind === 'missing' ? [] : [{ clientScanId: kind === 'foreign' ? id(990) : batch.scans[0]!.clientScanId, status: kind === 'invalid' ? '???' : 'accepted' }] as never })));
    assert.equal((await f.store.state(user, eventId)).scans[0]!.status, 'pending');
  }
  const f = fixture(); await f.store.save(user, snapshot(), event); await f.store.scan(user, eventId, hash(1));
  await f.store.sync(user, eventId, async batch => ({ results: [{ clientScanId: batch.scans[0]!.clientScanId, status: 'already_validated' }] }));
  assert.equal((await f.store.state(user, eventId)).scans[0]!.status, 'conflict');
  assert.equal((await f.store.scan(user, eventId, hash(1))).status, 'duplicate');
});
test('storage failures and corruption fail closed without returning admission', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); f.failWrites(true);
  await assert.rejects(f.store.scan(user, eventId, hash(1)), /DISK_FULL/); f.failWrites(false);
  assert.equal((await f.store.state(user, eventId)).scans.length, 0);
  const key = [...f.memory.keys()].find(key => key.endsWith(eventId))!; f.memory.set(key, '{broken');
  await assert.rejects(f.store.scan(user, eventId, hash(1)));
  await assert.rejects(f.store.save(user, snapshot(), event));
  assert.equal(f.memory.get(key), '{broken');
});
test('users and event scopes never share tickets; revoked staff cannot admit offline', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event);
  assert.equal((await f.store.scan(id(88), eventId, hash(1))).status, 'unprepared');
  assert.deepEqual(await f.store.events(id(88)), []);
  await f.store.scan(user, eventId, hash(1)); await f.store.revoke(user, eventId);
  assert.equal((await f.store.scan(user, eventId, hash(2))).status, 'revoked'); assert.deepEqual(await f.store.events(user), []);
  assert.equal((await f.store.state(user, eventId)).scans[0]!.status, 'pending');
});
test('camera gate serializes work, waits after completion and ignores a QR continuously held in view', async () => {
  let now = 0;
  const gate = new AdmissionGate(() => now); let calls = 0, release!: () => void; const pause = new Promise<void>(resolve => { release = resolve; });
  const work = async () => { calls++; await pause; return { status: 'valid' as const, ticketId: id(calls), ticketType: 'VIP', eventTitle: event.title, validatedAt: new Date(time).toISOString() }; };
  const first = gate.run(hash(1), work, 'camera'); now = 9000;
  assert.equal(await gate.run(hash(2), work, 'camera'), undefined, 'Long requests still serialize');
  release(); await first;
  for (let frame = 0; frame < 100; frame++) { now += 100; assert.equal(await gate.run(hash(1), work, 'camera'), undefined); }
  assert.equal(calls, 1);
  assert.equal((await gate.run(hash(2), work, 'camera'))?.status, 'valid', 'The next ticket needs no button or camera restart');
  now += 400;
  assert.equal(await gate.run(hash(3), work, 'camera'), undefined);
  now += 200;
  assert.equal((await gate.run(hash(3), work, 'camera'))?.status, 'valid', 'A different QR is ready within 600 ms');
  now += 10000;
  assert.equal(await gate.run(hash(3), work, 'camera'), undefined, 'Silence is not evidence that the QR was removed');
  gate.resume(true);
  assert.equal((await gate.run(hash(3), work, 'camera'))?.status, 'valid');
});

test('scan failures, duplicates and manual submissions need explicit acknowledgment', async () => {
  let now = 0; const gate = new AdmissionGate(() => now);
  await assert.rejects(gate.run(hash(1), async () => { throw new Error('FAIL'); }));
  const work = async () => ({ status: 'duplicate' as const, ticketId: id(1), ticketType: 'VIP' });
  now = 10000;
  assert.equal(await gate.run(hash(2), work, 'camera'), undefined);
  gate.resume();
  assert.equal((await gate.run(hash(1), work))?.status, 'duplicate');
  now += 10000;
  assert.equal(await gate.run(hash(2), work, 'camera'), undefined);
});

test('account and temporary validation send stable attempt IDs and preserve replay and gate attribution', async () => {
  const calls: {path:string; body:unknown}[]=[];
  const api=createScannerApi(createHttp('https://mock/api/v1', async (input, init) => {
    calls.push({path:new URL(String(input)).pathname, body:JSON.parse(String(init?.body))});
    return Response.json({status:'valid', ticketId:id(100), ticketType:'VIP', eventTitle:event.title, validatedAt:new Date(time).toISOString(), replayed:true, gateLabel:'Gate A', invitationLabel:'Guest', eventId});
  }));
  const attempt = id(345);
  const response = await api.validate(eventId, hash(1), 'account', attempt);
  assert.deepEqual(calls[0]?.body,{validationHash:hash(1),attemptId:attempt});
  assert.equal(response.replayed,true);
  assert.equal(response.gateLabel,'Gate A');
  const session={sessionToken:'quick-token', label:'Gate A',eventTitle:event.title,locationName:'Club',expiresAt:event.endTime};
  await api.quickValidate(session,'1234 5678 9012', time, attempt, 'manual');
  assert.equal(calls[1]?.path,'/api/v1/ticket-validation/quick-access/validate-code');
  assert.deepEqual(calls[1]?.body,{code:'123456789012',attemptId:attempt});
  await api.quickValidate(session,hash(3), time, attempt, 'manual');
  assert.deepEqual(calls[2]?.body,{validationHash:hash(3),attemptId:attempt});
  await assert.rejects(api.quickValidate(session,'123456789012', time, attempt, 'camera'));
  assert.equal(calls.length,3);
});

test('access bounds survive decoding and a grant can start at the gate opening before show time', async () => {
  const assigned={...event, accessStartsAt:'2026-10-10T15:00:00Z', accessEndsAt:'2026-10-11T01:00:00Z'};
  const api = createScannerApi(createHttp('https://mock/api/v1',async (_, init) =>Response.json(init?.method==='POST'?{url:'local'}:[assigned])));
  assert.deepEqual((await api.events('account'))[0],assigned);
  await api.createAccess(assigned, 'Gate A', assigned.accessStartsAt, assigned.accessEndsAt,'account');
  await assert.rejects(api.createAccess(assigned, 'Gate A', '2026-10-09T14:59:59Z', assigned.accessEndsAt,'account'));
});

test('the scan frame fits short, tall, tablet and unmeasured camera viewports', () => {
  for (const [width, height] of [[350, 620], [350, 220], [900, 400], [400, 0], [0, 400]]) {
    const side = scannerFrameSize(width!, height!);
    assert.ok(side >= 0 && side <= Math.min(width!, height!) && side <= 340);
  }
  assert.equal(scannerFrameSize(NaN, 400), 0);
});

test('device going offline bypasses online consumption before the periodic event query notices', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event);
  let calls = 0;
  const result = await admitTicket({ userId: user, eventId, hash: hash(1), offline: false, isOffline: async () => true, store: f.store, sync: async () => { calls++; }, validate: async () => { calls++; throw Error('must not consume'); } });
  assert.equal(result.status, 'accepted'); assert.equal(calls, 0);
  assert.equal((await f.store.state(user, eventId)).scans[0]?.status, 'pending');
});

test('network loss before validation preserves pending sync IDs and allows a different prepared ticket locally', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); await f.store.scan(user, eventId, hash(1));
  const originalId = (await f.store.state(user, eventId)).scans[0]!.clientScanId;
  const options = { userId: user, eventId, hash: hash(2), offline: false, store: f.store, sync: async () => { throw new ApiError(0, 'TIMEOUT'); }, validate: async () => { throw Error('must not consume'); } };
  assert.equal((await admitTicket(options)).status, 'accepted');
  assert.equal((await f.store.state(user, eventId)).scans[0]!.clientScanId, originalId);
  await assert.rejects(admitTicket({ ...options, hash: hash(3), sync: async () => { throw new ApiError(403, 'DENIED'); } }));
});
test('ambiguous online timeout is durably blocked from later offline admission and no POST follows failed storage', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); let calls = 0;
  const options = { userId: user, eventId, hash: hash(1), offline: false, store: f.store, sync: async () => {}, validate: async () => { calls++; throw new ApiError(0, 'TIMEOUT'); } };
  await assert.rejects(admitTicket(options));
  assert.equal((await f.store.scan(user, eventId, hash(1))).status, 'uncertain');
  const restarted = createOfflineScanner(f.storage, () => id(999), () => time);
  assert.equal((await restarted.scan(user, eventId, hash(1))).status, 'uncertain');
  f.failWrites(true); await assert.rejects(admitTicket({ ...options, hash: hash(2) })); assert.equal(calls, 1);
});
test('online acceptance records dedup ledger and sync failure prevents consume; access denial revokes offline', async () => {
  const f = fixture(); await f.store.save(user, snapshot(), event); let calls = 0;
  const options = { userId: user, eventId, hash: hash(1), offline: false, store: f.store, sync: async () => {}, validate: async () => { calls++; return { status: 'valid' as const, ticketId: id(1000), ticketType: 'General', eventTitle: event.title, validatedAt: new Date(time).toISOString() }; } };
  assert.equal((await admitTicket(options)).status, 'valid'); assert.equal((await f.store.scan(user, eventId, hash(1))).status, 'duplicate');
  await assert.rejects(admitTicket({ ...options, hash: hash(2), sync: async () => { throw new Error('SYNC'); } })); assert.equal(calls, 1);
  await assert.rejects(admitTicket({ ...options, validate: async () => { throw new ApiError(403, 'DENIED'); } })); assert.equal((await f.store.scan(user, eventId, hash(2))).status, 'revoked');
});
test('scanner API uses exact scope and bearer, rejects invalid input and keeps quick scanner auth isolated', async () => {
  const requests: { url: string; init: RequestInit }[] = [];
  const api = createScannerApi(createHttp('https://mock/api/v1', async (input, init) => { requests.push({ url: String(input), init: init ?? {} }); return new Response(JSON.stringify({ status: 'already_validated', ticketId: id(1000), ticketType: 'General', eventTitle: event.title, validatedAt: new Date(time).toISOString() }), { status: 200 }); }));
  assert.equal((await api.validate(eventId, hash(1), 'account-token')).status, 'already_validated');
  assert.equal(requests[0]!.url, `https://mock/api/v1/dashboard/ticket-validation/events/${eventId}/tickets/validate`);
  assert.equal(new Headers(requests[0]!.init.headers).get('Authorization'), 'Bearer account-token');
  await assert.rejects(api.validate('../events', hash(1), 'token'));
  await assert.rejects(api.validate(eventId, 'null', 'token'));
  await assert.rejects(api.quickValidate({ sessionToken: 'quick-token', label: 'Gate', eventTitle: event.title, locationName: 'Club', expiresAt: new Date(time - 1).toISOString() }, hash(1), time));
  assert.equal(requests.length, 1);
  await api.quickValidate({ sessionToken: 'quick-token', label: 'Gate', eventTitle: event.title, locationName: 'Club', expiresAt: new Date(time + 1).toISOString() }, hash(1), time);
  assert.equal(new Headers(requests[1]!.init.headers).get('Authorization'), 'Bearer quick-token');
  assert.equal(requests[1]!.url, 'https://mock/api/v1/ticket-validation/quick-access/validate');
});

test('camera candidates must be unambiguous and inside the measured preview when available', () => {
  const box = {x: 40,y: 180,width: 240,height:240};
  const bounds = {origin:{x:50,y:240},size:{width:80,height:80}};
  assert.ok(insideScannerFrame(bounds,box));
  assert.ok(!insideScannerFrame({...bounds,origin:{x:280,y:240}},box));
  assert.ok(!insideScannerFrame({...bounds,origin:{x:60,y:30}},box));
  assert.ok(insideScannerFrame(bounds,undefined));
  assert.equal(singleCandidate([hash(1),hash(1)]),hash(1));
  assert.equal(singleCandidate([hash(1),hash(2)]),undefined);
});
test('unavailable journal leaves online validation only and never consumes from an older package',async()=>{
  const f=fixture();
  await f.store.save(user,snapshot(),event);
  await f.store.scan(user,eventId,hash(1));
  const pending=(await f.store.state(user,eventId)).scans[0]!;
  const attempts:string[]=[];
  const validate=async (_:string,key:string)=>{
    attempts.push(key);
    return {status:"valid" as const,ticketId:id(1001),ticketType:"General",eventTitle:event.title,validatedAt:new Date(time).toISOString()};
  };
  const options={userId:user,eventId,hash:hash(2),offline:false,store:f.store,onlineOnly:true,attemptId:id(23),
    sync:async()=>{throw Error("do not touch the unavailable journal");},validate};
  await assert.rejects(admitTicket({...options,offline:true}),/ONLINE_ONLY/);
  await assert.rejects(admitTicket({...options,isOffline:async()=>true}),/ONLINE_ONLY/);
  await assert.rejects(admitTicket({...options,attemptId:undefined}),/ONLINE_ONLY/);
  assert.equal((await admitTicket(options)).status,"valid");
  assert.equal((await admitTicket({...options,hash:"1234 5678 9012",attemptId:id(24),validateManual:validate})).status,"valid");
  assert.deepEqual(attempts,[id(23),id(24)]);
  assert.deepEqual((await f.store.state(user,eventId)).scans,[pending]);
});
