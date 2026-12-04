// Uses the actual production export; every API response is isolated and simulated.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');

withBrowser(async ({ base, call, evaluate, until, errors, capture }) => {
  const nextOrigin = process.env.DIAGNOSTICS_NEXT_URL;
  if (nextOrigin) assert.ok(['localhost', '127.0.0.1'].includes(new URL(nextOrigin).hostname));
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function mock() {
    const original = window.fetch.bind(window);
    const params = new URL(location.href).searchParams, role = params.get('role') || 'admin';
    const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
    const user = { id: id(1), role, username: 'QA', email: 'qa@example.test', preferredLanguage: 'en', hasPassword: true, createdAt: '2026-10-12T00:00:00Z' };
    localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'diagnostics-qa-only', user }));
    localStorage.setItem('pulse_token', 'diagnostics-qa-only');
    localStorage.setItem('i18nextLng', 'en');
    const qa = window.__qa = { requests: [], reports: [], offline: params.has('offline'), failList: false, empty: false, export: null, unexpected: [] };
    const row = (n, platform = 'ios') => ({ id: id(n), occurredAt: new Date().toISOString(), receivedAt: new Date().toISOString(), platform, appVersion: '1.0.0', buildVersion: '12', osVersion: '26.0', errorType: 'TypeError', category: 'property_access', screen: 'Checkout', fatal: true, breadcrumbs: ['Home', 'Checkout'], frames: [{ file: 'index.bundle', function: 'showTicket', line: 1, column: 1234 }], fingerprint: 'a'.repeat(64) });
    const objectURL = URL.createObjectURL.bind(URL);
    URL.createObjectURL = blob => { if (blob.type === 'application/json') void blob.text().then(raw => { qa.export = JSON.parse(raw); }); return objectURL(blob); };
    // Capture the export content without downloading into the developer's Downloads directory.
    const anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (this.download === 'spottr-errors.json') return; return anchorClick.call(this); };
    window.fetch = async (input, options = {}) => {
      const url = new URL(String(input), location.origin), route = url.pathname.split('/api/v1')[1];
      if (!route) { if (url.origin === location.origin) return original(input, options); throw Error('Unexpected external request'); }
      const auth = new Headers(options.headers).get('Authorization');
      qa.requests.push({ route, platform: url.searchParams.get('platform'), cursor: url.searchParams.get('cursor'), auth });
      const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
      if (route === '/diagnostics/errors') {
        qa.reports.push({ report: JSON.parse(options.body), auth, credentials: options.credentials });
        if (qa.offline) throw Error('offline');
        return new Response(null, { status: 204 });
      }
      if (route === '/admin/client-errors') {
        if (role !== 'admin') return reply({}, 403);
        if (qa.failList) return reply({}, 503);
        if (qa.empty) return reply({ items: [], nextCursor: '' });
        const platform = url.searchParams.get('platform') || 'ios';
        const report = row(url.searchParams.get('cursor') ? 11 : 10, platform);
        if (params.has('nativeCrash')) Object.assign(report, { errorType: 'Unknown', category: 'unknown', screen: 'Unknown', breadcrumbs: [], frames: [],
          nativeCrash: { signal: 6, exceptionType: 10, frames: [{ imageUuid: '70b89f27-1634-3580-a695-57cdb41d7743', offset: 1888 }] } });
        if (params.has('handled')) Object.assign(report, { operation: 'scanner_sync', failure: 'server_error', httpStatus: 503,
          errorCode: 'HTTP_SERVICE_UNAVAILABLE', safeMessage: 'The service is temporarily unavailable.', errorSource: 'api', endpoint: 'scanner', httpMethod: 'POST', requestId: '583f24c4-53cd-482e-a324-487a9b7c2846' });
        return reply({ items: [report], nextCursor: url.searchParams.get('cursor') ? '' : 'page2' });
      }
      if (route === '/auth/me' || route === '/users/me') return reply(user);
      if (route === '/users/me/tickets' && params.has('ticketFailure')) return reply({ error: 'private@example.test secret-payment-details' }, 503);
      if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
      if (route.startsWith('/admin/') || ['/events', '/users/me/hidden-categories', '/users/me/saved-events', '/users/me/tickets', '/users/me/orders', '/friends', '/feed', '/promotions/active'].includes(route)) return reply([]);
      qa.unexpected.push(route); return reply({}, 404);
    };
  }.toString()})();` });
  if (nextOrigin) {
    await call('Page.navigate', { url: nextOrigin + '/admin/errors?nativeCrash=1' });
    const report = `Array.from(document.querySelectorAll('summary')).find(e => e.textContent.includes('Native crash'))`;
    await until(report);
    await evaluate(`${report}.click()`);
    await until(`document.body.innerText.includes('MetricKit · Signal SIGABRT · Exception 10') && document.body.innerText.includes('70b89f27-1634-3580-a695-57cdb41d7743 + 0x760')`);
    await capture('next-diagnostics-native-crash');
    assert.ok(await evaluate(`window.__qa.requests.some(r => r.route === '/admin/client-errors' && r.auth === 'Bearer diagnostics-qa-only')`));
    assert.deepEqual(errors, []);
    console.log('PASS Next Admin displays native crash and relative frames');
    return;
  }
  const open = path => call('Page.navigate', { url: base + (path.startsWith('/admin') ? path + (path.includes('?') ? '&' : '?') + 'section=errors' : path) });
  const button = label => `Array.from(document.querySelectorAll('[data-testid="client-errors-panel"] [role="button"]')).find(el=>el.textContent.trim()===${JSON.stringify(label)})`;
  const press = async label => { await until(button(label)); await evaluate(`${button(label)}.click()`); };

  await open('/admin?role=user');
  await until(`document.body.innerText.includes('Administrator access required')`);
  assert.equal(await evaluate(`window.__qa.requests.filter(r=>r.route.startsWith('/admin/')).length`), 0);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="client-errors-panel"]')`), false);
  await open('/admin?offline=1'); await until(button('Application errors'));
  await until(`window.__qa.requests.some(r=>r.route==='/admin/client-errors')`);
  await evaluate(`{const error=new TypeError('Cannot read properties of undefined person@example.test sk_test_private'); error.stack='TypeError: '+error.message+'\\n    at showTicket (https://private.test/index.bundle?token=secret:1:200)';window.dispatchEvent(new ErrorEvent('error',{error}));}`);
  await until('window.__qa.reports.length===1');
  const first = await evaluate('window.__qa.reports[0]');
  assert.equal(first.auth, null); assert.equal(first.credentials, 'omit');
  assert.equal(first.report.screen, 'Admin');
  assert.equal(JSON.stringify(first.report).includes('private'), false);
  assert.equal(first.report.frames[0].file, 'index.bundle');
  await open('/admin'); await until('window.__qa.reports.length===1');
  assert.equal(await evaluate('window.__qa.reports[0].report.id'), first.report.id, 'Restart retries the same report');
  console.log('PASS production error listener, no bearer/cookies, offline persistence and restart delivery');

  await until('document.body.innerText.includes("property_access")');
  await press('Technical details'); await until(`document.body.innerText.includes('showTicket (index.bundle:1:1234)')`);
  await press('More'); await until(`document.body.innerText.includes('2 occurrences in loaded reports')`);
  assert.equal(await evaluate(`document.querySelectorAll('[data-testid="client-error-details"]').length`), 1, 'Repeated reports are grouped');
  await press('Export JSON (loaded reports)'); await until('window.__qa.export');
  assert.equal(await evaluate('window.__qa.export.reports.length'), 2);
  assert.equal(await evaluate('window.__qa.export.reports[0].frames[0].column'), 1234);
  await capture('diagnostics-admin-reports');
  await press('android'); await until(`document.querySelectorAll('[data-testid="client-error-details"]').length===1 && document.body.innerText.includes('android · v1.0.0')`);
  assert.ok(await evaluate(`window.__qa.requests.filter(r=>r.route==='/admin/client-errors').every(r=>r.auth==='Bearer diagnostics-qa-only')`));
  await evaluate('window.__qa.failList=true'); await press('Refresh'); await until(`document.body.innerText.includes('Reports could not be loaded.')`);
  await evaluate('window.__qa.failList=false;window.__qa.empty=true'); await press('Refresh'); await until(`document.body.innerText.includes('No reported errors.')`);
  await capture('diagnostics-admin-empty');
  assert.deepEqual(await evaluate('window.__qa.unexpected'), []);
  assert.deepEqual(errors, []);
  console.log('PASS admin-only panel, details, pagination, export, filters and error/retry/empty states');

  await open('/users/me/tickets?role=user&ticketFailure=1');
  await until(`window.__qa.reports.some(r=>r.report.operation==='tickets_load')`);
  const ticketReports = await evaluate(`window.__qa.reports.filter(r=>r.report.operation==='tickets_load')`);
  assert.equal(ticketReports.length, 1);
  assert.equal(ticketReports[0].report.httpStatus, 503);
  assert.equal(ticketReports[0].report.failure, 'server_error');
  assert.equal(ticketReports[0].auth, null);
  assert.equal(JSON.stringify(ticketReports).includes('private@example'), false);
  assert.equal(JSON.stringify(ticketReports).includes('secret-payment'), false);
  await open('/admin?handled=1');
  await until(`document.body.innerText.includes('Synchronizing scans') && document.body.innerText.includes('Internal server error · HTTP 503')`);
  await until(`document.body.innerText.includes('Client reported: api') && document.body.innerText.includes('HTTP_SERVICE_UNAVAILABLE') && document.body.innerText.includes('583f24c4-53cd-482e-a324-487a9b7c2846')`);
  await press('Export JSON (loaded reports)'); await until('window.__qa.export');
  assert.equal(await evaluate('window.__qa.export.reports[0].errorCode'), 'HTTP_SERVICE_UNAVAILABLE');
  assert.equal(await evaluate('window.__qa.export.reports[0].endpoint'), 'scanner');
  await capture('diagnostics-handled-failure');
  assert.deepEqual(errors, []);
  console.log('PASS handled ticket failure collected automatically, sanitized and shown with operation/reason in Admin');

  await open('/admin?nativeCrash=1');
  await until(`document.body.innerText.includes('Native crash')`);
  await press('Technical details');
  await until(`document.body.innerText.includes('MetricKit · Signal SIGABRT · Exception 10') && document.body.innerText.includes('70b89f27-1634-3580-a695-57cdb41d7743 + 0x760')`);
  await press('Export JSON (loaded reports)'); await until('window.__qa.export');
  assert.equal(await evaluate('window.__qa.export.reports[0].nativeCrash.frames[0].offset'), 1888);
  await capture('diagnostics-native-crash');
  assert.deepEqual(errors, []);
  console.log('PASS native crash is identified and technical details survive admin export');
}).catch(error => { console.error(error); process.exitCode = 1; });
