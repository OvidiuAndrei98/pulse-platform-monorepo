import assert from 'node:assert/strict';
import test from 'node:test';
import { createNativeCrashReporting } from '../src/diagnostics/nativeCrashReporting';
import { diagnosticStack, diagnosticTitle } from '@packages/app-core/diagnostics/presentation';
import { parseReport, type ErrorReport } from '@packages/app-core/diagnostics/report';

const now = Date.parse('2026-12-04T00:00:00Z');
const summary = { signal: 6, exceptionType: 10, frames: [{ imageUuid: '70B89F27-1634-3580-A695-57CDB41D7743', offset: 1888 }] };
const queued = { id: '00000000-0000-4000-8000-000000000001', occurredAt: new Date(now).toISOString(), appVersion: '1.0.0',
  buildVersion: '12', osVersion: '27.2.1', nativeCrash: summary };
const turn = () => new Promise(resolve => setImmediate(resolve));

function fixture(send: (report: ErrorReport, signal: AbortSignal) => Promise<{ status: number }>) {
  let enabled = false, checks = 0, at = now;
  let rows: unknown[] = [];
  const acknowledged: string[] = [];
  const controller = createNativeCrashReporting({
    getEnabled: async () => enabled,
    setEnabled: async next => { enabled = next; if (!next) rows = []; },
    readPending: async () => { checks++; return JSON.stringify(rows); },
    acknowledge: async id => { acknowledged.push(id); rows = []; },
  }, send, () => at);
  return { controller, acknowledged, reads: () => checks, store: (value: unknown) => { rows = [value]; },
    advance: (ms: number) => { at += ms; } };
}

test('native crash consent defaults off; opt-in sends only the allowlisted report once', async () => {
  const sent: ErrorReport[] = [];
  const f = fixture(async report => { sent.push(report); return { status: 204 }; });
  await f.controller.initialize();
  await f.controller.flush();
  assert.equal(f.controller.snapshot().enabled, false);
  assert.equal(f.reads(), 0);
  f.store({ ...queued, rawReport: 'private.ips', accountId: 'private', nativeCrash: { ...summary,
    frames: [{ ...summary.frames[0], address: 'private absolute address' }] } });
  await f.controller.setEnabled(true);
  await turn();
  assert.equal(f.controller.snapshot().enabled, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.nativeCrash?.frames[0]!.imageUuid, summary.frames[0]!.imageUuid.toLowerCase());
  assert.doesNotMatch(JSON.stringify(sent), /private|accountId/);
  assert.deepEqual(f.acknowledged, [queued.id]);
  assert.equal(diagnosticTitle(sent[0]!, true), 'Crash nativ');
  assert.match(diagnosticStack(sent[0]!, false), /SIGABRT.*Exception 10[\s\S]*0x760/);
});

test('network loss and an older API keep the pending ID and honor retry backoff', async () => {
  const ids: string[] = [];
  const f = fixture(async report => {
    ids.push(report.id);
    if (ids.length === 1) throw Error('offline');
    return { status: ids.length === 2 ? 400 : 204 };
  });
  await f.controller.initialize();
  f.store(queued);
  await f.controller.setEnabled(true);
  await turn();
  assert.deepEqual(f.acknowledged, []);
  f.advance(60000);
  await f.controller.flush();
  await f.controller.flush();
  assert.equal(ids.length, 2);
  assert.deepEqual(f.acknowledged, []);
  f.advance(300000);
  await f.controller.flush();
  assert.deepEqual(ids, [queued.id, queued.id, queued.id]);
  assert.deepEqual(f.acknowledged, [queued.id]);
});

test('turning sharing off cancels an in-flight upload and prevents further reads', async () => {
  let signal: AbortSignal | undefined, finish: ((value: { status: number }) => void) | undefined;
  const f = fixture(async (_, current) => { signal = current; return new Promise(resolve => { finish = resolve; }); });
  await f.controller.initialize();
  f.store(queued);
  await f.controller.setEnabled(true);
  await turn();
  assert.ok(signal && finish);
  await f.controller.setEnabled(false);
  assert.equal(signal.aborted, true);
  finish({ status: 204 });
  await turn();
  await f.controller.flush();
  assert.deepEqual(f.acknowledged, []);
  assert.equal(f.reads(), 1);
});

test('native report parser rejects mixed reports, invalid offsets and wrong platforms', () => {
  const r = { ...queued, platform: 'ios', category: 'unknown', errorType: 'Unknown', fatal: true,
    screen: 'Unknown', breadcrumbs: [], frames: [] };
  assert.ok(parseReport(r).nativeCrash);
  for (const bad of [{ ...r, platform: 'android' }, { ...r, screen: 'Explore' }, { ...r, fatal: false },
    { ...r, nativeCrash: { ...summary, frames: [{ ...summary.frames[0], offset: -1 }] } },
    { ...r, nativeCrash: { ...summary, frames: [{ imageUuid: '/private/path', offset: 20 }] } }])
    assert.throws(() => parseReport(bad));
});
