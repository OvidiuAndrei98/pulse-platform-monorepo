import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, reportError } from '@packages/app-core/diagnostics/report';

test('admin reports retain safe simulator provenance and reject private context', () => {
  const report = reportError(new Error('private message'), { id:'00000000-0000-4000-8000-000000000002',occurredAt:new Date().toISOString(),fatal:false,platform: 'web', appVersion: '1.0.0', buildVersion: '1', osVersion: 'unknown', screen: 'Home', breadcrumbs: [] });
  const simulation = { runId: '00000000-0000-4000-8000-000000000001', scenario: 'party', step: 'checkout' };
  assert.deepEqual(parseReport({ ...report, simulation }).simulation, simulation);
  assert.throws(() => parseReport({ ...report, simulation: { ...simulation, step: 'checkout?secret=private' } }));
  assert.throws(() => parseReport({ ...report, simulation: { ...simulation, runId: 'private-user' } }));
});
