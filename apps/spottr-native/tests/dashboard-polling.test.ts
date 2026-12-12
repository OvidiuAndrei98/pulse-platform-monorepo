import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function mount(enabled = true, interval: number | undefined = 15000) {
  let effect: (() => (() => void) | undefined) | undefined, cleanup: (() => void) | undefined;
  let foreground = true, calls = 0, renders = 0;
  const timers = new Map<number, () => void>(), options: unknown[] = [];
  let now = 0, failed = false;
  const document = { hidden: false }, navigator = { onLine: true };
  const refetch = async (value: unknown) => { calls++; options.push(value); return { isError: failed }; };
  const deps: Record<string, unknown> = {
    react: { useCallback: (callback: unknown) => callback },
    '@react-navigation/native': { useFocusEffect: (callback: typeof effect) => { effect = callback; } },
    '@tanstack/react-query': { focusManager: { isFocused: () => foreground } },
  };
  const exports: any = {};
  runInNewContext(ts.transpileModule(readFileSync(resolve(__dirname, '../src/dashboard/useDashboardPolling.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: (name: string) => { assert.ok(name in deps, name); return deps[name]; },
    setInterval: (callback: () => void, delay: number) => { assert.equal(delay, 15000); timers.set(1, callback); return 1; },
    clearInterval: (id: number) => timers.delete(id), document, navigator, Date: { now: () => now },
  });
  const render = (active = enabled, delay = interval) => { cleanup?.(); renders++; exports.useDashboardPolling(refetch, active, delay); };
  render();
  return { timers, options, calls: () => calls, renders: () => renders, render,
    focus() { cleanup = effect?.(); }, blur() { cleanup?.(); cleanup = undefined; },
    document, navigator, fail(value: boolean) { failed = value; },
    tick() { now += interval; for (const callback of timers.values()) callback(); },
    background(value: boolean) { foreground = !value; },
  };
}

test('dashboard polling follows focus without rerendering the workspace', () => {
  const ui = mount();
  ui.tick(); assert.equal(ui.calls(), 0);
  ui.focus(); assert.equal(ui.calls(), 0, 'Focus retains the existing query fetch policy');
  ui.tick(); assert.equal(ui.calls(), 1);
  assert.equal((ui.options[0] as any).cancelRefetch, false, 'In-flight queries are reused');
  ui.blur(); ui.tick(); assert.equal(ui.calls(), 1);
  ui.focus(); ui.tick(); assert.equal(ui.calls(), 2);
  assert.equal(ui.renders(), 1, 'Focus changes run effects without rebuilding the page');
});

test('polling pauses in the background and cannot outlive its enabled workspace', () => {
  const ui = mount(); ui.focus(); ui.background(true); ui.tick(); assert.equal(ui.calls(), 0);
  ui.background(false); ui.tick(); assert.equal(ui.calls(), 1);
  ui.render(false); ui.focus(); ui.tick(); assert.equal(ui.calls(), 1); assert.equal(ui.timers.size, 0);
  ui.render(true); ui.focus(); assert.equal(ui.timers.size, 1);
  ui.blur(); assert.equal(ui.timers.size, 0);
});

test('slow calls join, hidden or offline screens pause, failures back off then recover', async () => {
  const ui = mount();
  const settle = () => new Promise(resolve => setImmediate(resolve));
  ui.focus();
  ui.document.hidden = true; ui.tick();
  ui.document.hidden = false; ui.navigator.onLine = false; ui.tick();
  assert.equal(ui.calls(), 0);
  ui.navigator.onLine = true;
  ui.tick(); ui.tick();
  assert.equal(ui.calls(), 1);
  await settle();
  ui.fail(true);
  ui.tick(); await settle();
  ui.tick(); assert.equal(ui.calls(), 2);
  ui.tick(); await settle();
  ui.fail(false);
  ui.tick(); ui.tick(); ui.tick();
  assert.equal(ui.calls(), 3);
  ui.tick(); await settle();
  ui.tick(); assert.equal(ui.calls(), 5);
  ui.blur();
});

test('queries without periodic refresh do not install an interval', () => {
  const ui = mount(true, 0); ui.focus(); ui.tick();
  assert.equal(ui.timers.size, 0); assert.equal(ui.calls(), 0);
});

test('only a manual pull can start the native refresh control, including during polling', async () => {
  const source = readFileSync(resolve(__dirname, '../src/ui/usePullRefresh.ts'), 'utf8');
  const hooks = {} as typeof import('../src/ui/usePullRefresh');
  let refreshing = false, calls = 0;
  const pending = { current: false };
  const react = {
    useRef: () => pending,
    useState: () => [refreshing, (value: boolean) => { refreshing = value; }],
  };
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: hooks, require: (name: string) => { assert.equal(name, 'react'); return react; } });
  let finish!: () => void;
  const inFlight = new Promise<void>(resolve => { finish = resolve; });
  const render = () => hooks.usePullRefresh(() => { calls++; return inFlight; });
  assert.equal(render().refreshing, false);
  const first = render().onRefresh();
  await render().onRefresh();
  assert.equal(calls, 1);
  assert.equal(render().refreshing, true);
  finish();
  await first;
  assert.equal(render().refreshing, false);
  const failed = hooks.usePullRefresh(async () => { throw Error('offline'); });
  await assert.rejects(failed.onRefresh(), /offline/);
  assert.equal(render().refreshing, false);
  assert.equal(pending.current, false);
});
