import { parseReport, type ErrorReport } from '@packages/app-core/diagnostics/report';

export type NativeCrashBridge = {
  getEnabled(): Promise<boolean>;
  setEnabled(enabled: boolean): Promise<void>;
  readPending(): Promise<string>;
  acknowledge(id: string): Promise<void>;
};

const pendingTTL = 7 * 86400000;
const invalidId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function createNativeCrashReporting(bridge: NativeCrashBridge, send: (report: ErrorReport, signal: AbortSignal) => Promise<{ status: number; retryAfter?: number }>, now = Date.now) {
  let state: { ready: boolean; enabled: boolean; busy: boolean; failed: boolean; retryChoice?: boolean } =
    { ready: false, enabled: false, busy: false, failed: false };
  let revision = 0, retryAt = 0, request: AbortController | undefined;
  let loading: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  function publish(value: Partial<typeof state>) {
    state = { ...state, ...value };
    listeners.forEach(listener => listener());
  }
  async function flush() {
    if (!state.enabled || state.busy || request || now() < retryAt) return;
    const current = new AbortController();
    request = current;
    const active = () => !current.signal.aborted && state.enabled && !state.busy;
    try {
      const raw = await bridge.readPending();
      const rows: unknown = raw.length <= 32768 ? JSON.parse(raw) : null;
      if (!Array.isArray(rows)) return;
      for (const row of rows.slice(0, 10)) {
        if (!active()) return;
        let report: ErrorReport;
        try {
          report = parseReport({ id: row.id, occurredAt: row.occurredAt, appVersion: row.appVersion,
            buildVersion: row.buildVersion, osVersion: row.osVersion, nativeCrash: row.nativeCrash,
            platform: 'ios', errorType: 'Unknown', category: 'unknown', fatal: true, screen: 'Unknown', breadcrumbs: [], frames: [] });
          if (!report.nativeCrash || Date.parse(report.occurredAt) < now() - pendingTTL || Date.parse(report.occurredAt) > now() + 300000)
            throw Error('INVALID_NATIVE_CRASH');
        } catch {
          if (typeof row?.id === 'string' && invalidId.test(row.id)) await bridge.acknowledge(row.id);
          continue;
        }
        const reply = await send(report, current.signal);
        if (!active()) return;
        if (reply.status < 200 || reply.status >= 300) {
          // An API that has not rolled out the optional field yet returns 400.
          // Keep the native report on disk until accepted or expired.
          retryAt = now() + Math.max(reply.status === 400 ? 300000 : 60000, Math.min(900000, (reply.retryAfter ?? 0) * 1000));
          return;
        }
        await bridge.acknowledge(report.id);
      }
    } catch { if (active()) retryAt = now() + 60000; }
    finally {
      if (request === current) request = undefined;
      if (current.signal.aborted && state.enabled && !state.busy) void flush();
    }
  }
  function initialize() {
    if (state.ready) return Promise.resolve();
    if (loading) return loading;
    const token = revision;
    loading = bridge.getEnabled().then(enabled => {
      if (token !== revision) return;
      publish({ ready: true, enabled: enabled === true, failed: false });
      void flush();
    }).catch(() => {
      if (token === revision) publish({ ready: false, enabled: false, failed: true });
    }).finally(() => { loading = undefined; });
    return loading;
  }
  return {
    initialize,
    flush,
    snapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async setEnabled(enabled: boolean) {
      if (state.busy || !state.ready) return;
      const token = ++revision;
      if (!enabled) request?.abort();
      publish({ busy: true, failed: false, retryChoice: undefined, ...(enabled ? {} : { enabled: false }) });
      try {
        await bridge.setEnabled(enabled);
        if (token !== revision) return;
        retryAt = 0;
        publish({ enabled, busy: false });
        void flush();
      } catch {
        if (token === revision) publish({ busy: false, enabled: false, failed: true, retryChoice: enabled });
      }
    },
  };
}
