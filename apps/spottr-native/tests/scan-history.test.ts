import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttp } from '../src/data/http';
import { createScannerApi, parseScanHistory } from '../src/scanner/data';

const id = '00000000-0000-4000-8000-000000000001';
const scan = { ticketId: id, ticketType: 'VIP', validatedAt: '2026-10-14T01:00:00.123456Z', scannedBy: { userId: id, kind: 'user', name: 'Franco' } };
test('history retains actor identity and cursor, and never guesses names for deleted accounts', () => {
  const result = parseScanHistory({ totalScans: 42, scans: [scan], nextCursor: 'opaque_cursor' });
  assert.equal(result.scans[0]!.scannedBy.name, 'Franco');
  assert.equal(result.nextCursor, 'opaque_cursor');
  assert.equal(result.scans[0]!.validatedAt, scan.validatedAt);
  assert.equal(parseScanHistory({ totalScans: 1, scans: [{ ...scan, scannedBy: { kind: 'unknown', name: '' } }] }).scans[0]!.scannedBy.name, '');
  for (const value of [{totalScans:-1,scans:[]}, {totalScans:1,scans:[{...scan,scannedBy:undefined}]}, {totalScans:1,scans:[{...scan,validatedAt:'bad'}]}, {totalScans:1,scans:[{...scan,scannedBy:{name:'Someone',kind:'fake'}}]}, {totalScans:1,scans:[scan],nextCursor:'../evil'}]) assert.throws(() => parseScanHistory(value));
});
test('history requests filter on the server, carry authentication/cancellation, and reject malformed routing', async () => {
  const requests: {url:string;options:RequestInit}[] = [];
  const api = createScannerApi(createHttp('https://example.invalid', async (url, options) => {
    requests.push({ url: String(url), options: options! });
    return new Response(JSON.stringify({ totalScans: 1, scans: [scan] }), {status:200});
  }));
  const abort = new AbortController();
  await api.historyPage(id, 'qa-only', 'all', undefined, abort.signal);
  await api.historyPage(id, 'qa-only', 'mine', 'next_page');
  assert.match(requests[0]!.url, /\/scans\?scope=all&limit=30$/);
  assert.match(requests[1]!.url, /scope=mine&limit=30&cursor=next_page$/);
  assert.equal((requests[0]!.options.headers as Record<string,string>).Authorization, 'Bearer qa-only');
  assert.ok(requests[0]!.options.signal);
  await assert.rejects(api.historyPage('../other', 'qa-only', 'all'));
  await assert.rejects(api.historyPage(id, 'qa-only', 'all', '&scope=mine'));
  assert.equal(requests.length, 2);
});

test('registry and history preserve server filters, filtered totals and source without moving search terms into URLs', async () => {
  const requests: {url: URL; body?: unknown}[] = [];
  const entry = { ...scan, ticketTypeId: id, kind: 'ticket', source: 'offline' };
  const api = createScannerApi(createHttp('https://example.invalid', async (url, options) => {
    requests.push({ url: new URL(String(url)), body: options?.body ? JSON.parse(String(options.body)) : undefined });
    if (options?.method === 'POST') {
      return Response.json({ totalTickets: 100, totalScanned: 10, matchedTickets: 5, tickets: [{ ...entry, holder: 'Guest' }] });
    }
    return Response.json({ totalScans: 5, scans: [entry] });
  }));
  const filters = { ticketTypeId: id, kind: 'ticket', source: 'offline' } as const;
  const page = await api.registry(id, 'fixture', 'private-search', undefined, undefined, 1, { ...filters, status: 'checked_in' });
  assert.equal(page.matchedTickets, 5);
  assert.equal(page.tickets[0]?.source, 'offline');
  assert.equal(requests[0]?.url.search, '');
  assert.deepEqual(requests[0]?.body, { ...filters, status: 'checked_in', query: 'private-search', limit: 1 });
  const from = '2026-10-14T01:00:00+02:00';
  const history = await api.historyPage(id, 'fixture', 'mine', undefined, undefined, { ...filters, from });
  assert.equal(history.scans[0]?.ticketTypeId, id);
  assert.equal(requests[1]?.url.searchParams.get('from'), from);
  assert.equal(requests[1]?.url.searchParams.get('scope'), 'mine');
  assert.equal(requests[1]?.url.searchParams.get('source'), 'offline');
  assert.throws(() => parseScanHistory({ totalScans: 1, scans: [{ ...entry, source: 'invented' }] }));
});
