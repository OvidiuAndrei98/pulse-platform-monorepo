// Exercises the exported app with isolated, simulated accounts and API only.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');
const { selectScannerEvent } = require('./helpers/scanner-event.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

withBrowser(async ({ base, call, evaluate, until, click, input, delay, capture, errors }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function mock() {
    const original = window.fetch.bind(window), id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const query = new URL(location.href).searchParams, role = query.get('role') || 'user';
    const user = { id: id(2), username: 'Operations QA', email: 'qa@example.test', role, hasPassword: true, preferredLanguage: 'en', createdAt: '2026-10-07T12:00:00Z' };
    if (query.get('guest')) localStorage.removeItem('spottr-native.session.v1');
    else localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'operations-qa-only', user }));
    const qa = window.__qa = { requests: [], writes: [], unexpected: [], user, scanCount: 0, clipboardFails: true, copied: [], createdAccess: null };
    // Never write to the host clipboard. Exercise Expo's rejected async write
    // and false legacy fallback, then a successful retry with the exact link.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { if (qa.clipboardFails) throw new DOMException('QA clipboard denied', 'NotAllowedError'); qa.copied.push(text); } } });
    const execCommand = document.execCommand.bind(document);
    document.execCommand = (command, ...args) => command === 'copy' ? false : execCommand(command, ...args);
    const event = { id: id(1), organizerId: id(2), title: 'QA Night', description: 'A simulated event for regression checks.', category: 'TECHNO', city: 'Bucuresti', locationName: 'QA Club', startTime: '2026-01-01T20:00:00Z', endTime: '2035-10-11T04:00:00Z', status: 'published', latitude: 44.43, longitude: 26.1, ticketTypes: [], lineup: [], canManage: role !== 'user' };
    if (query.has('ended')) {
      event.startTime = '2020-01-01T12:00:00Z'; event.endTime = '2020-01-01T20:00:00Z';
      const snapshot = { snapshotId: id(80), eventId: event.id, eventTitle: event.title, generatedAt: '2020-01-01T10:00:00Z', expiresAt: event.endTime, ticketCount: 1, tickets: [{ ticketId: id(90), ticketType: 'General', validationHash: 'b'.repeat(64) }] };
      const scan = { ...snapshot.tickets[0], clientScanId: id(81), snapshotId: snapshot.snapshotId, deviceId: id(82), scannedAt: '2020-01-01T18:00:00Z', status: 'pending' };
      localStorage.setItem('spottr-native:scanner:v1:' + user.id + ':' + event.id, JSON.stringify({ version: 1, eventId: event.id, snapshot, event, revoked: false, scans: [scan], online: {}, attempts: {} }));
    }
    qa.validationEvents = query.has('ended') ? [] : [event];
    if (query.has('mixedAccess')) qa.validationEvents.push({ ...event, id: id(9), organizerId: id(8), title: 'Assigned gate', canManage: false });
    qa.organizer = { userId: id(20), username: 'Organizer', email: 'org@example.test', cui: '123456', companyName: 'QA Club SRL', verificationStatus: 'pending', submittedAt: '2026-10-10T18:00:00Z', updatedAt: '2026-10-10T18:00:00Z', stripeDetailsSubmitted: false, stripeChargesEnabled: false, stripePayoutsEnabled: false };
    window.fetch = async (url, options = {}) => {
      const parsed = new URL(String(url), location.origin);
      if (!parsed.pathname.includes('/api/v1/')) { if (parsed.origin === location.origin) return original(url, options); throw new Error('Unexpected external fetch'); }
      const route = parsed.pathname.split('/api/v1')[1], method = options.method || 'GET', body = options.body ? JSON.parse(options.body) : undefined;
      qa.requests.push({ route, method }); if (method !== 'GET') qa.writes.push({ route, method, body });
      const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
      if (route === '/wardrobe/mine') return reply({ deposits: [], staffAccess: false });
      if (route === '/diagnostics/errors') return new Response(null, { status: 204 });
      if (route === '/users/me') return reply(qa.user);
      if (route === '/auth/login') return reply({ token: 'operations-qa-only' });
      if (route === '/events') return reply([event]);
      if (route === '/events/' + id(1)) return reply(event);
      if (route.endsWith('/social')) return reply({ goingCount: 0, interestedCount: 0 });
      if (route === '/outings/groups') return reply([]);
      if (route === '/admin/organizers') return reply([qa.organizer]);
      if (route.endsWith('/verification')) { qa.organizer.verificationStatus = body.status; await new Promise(resolve => setTimeout(resolve, 150)); return reply(qa.organizer); }
      if (route.startsWith('/admin/')) return reply([]);
      if (route === '/dashboard/events') return reply([event]);
      if (route === '/dashboard/events/' + id(1)) return reply(event);
      if (route.startsWith('/dashboard/organizer/profile/') || route === '/dashboard/stripe/status') return reply({ userId: id(2), companyName: 'QA Club SRL', cui: '123456', fiscalAddress: 'QA Address', isVerified: true, verificationStatus: 'approved' });
      if (route === '/dashboard/ticket-validation/events') return reply(qa.validationEvents);
      if (route.endsWith('/tickets/search')) return reply({ totalTickets: 2, totalScanned: qa.scanCount ? 1 : 0, tickets: [] });
      if (route.endsWith('/offline-sync')) return reply({ results: body.scans.map(scan => ({ clientScanId: scan.clientScanId, status: 'accepted' })) });
      if (route.endsWith('/scans')) return reply({ totalScans: qa.scanCount ? 1 : 0, scans: qa.scanCount ? [{ ticketId: id(90), ticketType: 'General', validatedAt: '2026-10-11T18:00:00Z', scannedBy: { kind: 'user', name: 'Gate staff', userId: id(2) } }] : [] });
      if (route.endsWith('/my-scans')) return reply({ totalScans: qa.scanCount ? 1 : 0, scans: qa.scanCount ? [{ ticketId: id(90), ticketType: 'General', validatedAt: '2026-10-11T18:00:00Z' }] : [] });
      if (route === '/dashboard/ticket-validation/events/' + id(1) + '/staff') return reply([{ id: id(3), username: 'Gate staff', email: 'staff@example.test' }]);
      if (route === '/dashboard/ticket-validation/events/' + id(1) + '/quick-access') {
        if (method === 'POST') {
          qa.createdAccess = { id: id(40), ...body };
          return reply({ url: 'https://spottr.ro/scan?token=' + 'q'.repeat(64) });
        }
        return reply([{ id: id(41), label: 'Revoked gate', startsAt: event.startTime, endsAt: event.endTime, revokedAt: '2026-10-10T20:00:00Z' }, ...(qa.createdAccess ? [qa.createdAccess] : [])]);
      }
      if (route.endsWith('/tickets/validate')) { qa.scanCount++; return reply({ status: qa.scanCount > 1 ? 'already_validated' : 'valid', ticketId: id(90), ticketType: 'General', eventTitle: event.title, validatedAt: new Date().toISOString() }); }
      if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
      if (route === '/ticket-validation/quick-access/session') return reply({ sessionToken: 'qa-' + body.token, label: 'Quick ' + body.token[0], eventTitle: event.title, locationName: event.locationName, expiresAt: '2035-10-11T04:00:00Z' });
      if (route === '/ticket-validation/quick-access/validate') { await new Promise(resolve => setTimeout(resolve, 2500)); return reply({ status: 'valid', ticketId: id(90), ticketType: 'General', eventTitle: event.title, validatedAt: new Date().toISOString() }); }
      if (/^\/(users\/me\/(saved-events|tickets|orders|hidden-categories)|promotions\/active|friends|feed|profiles\/search)$/.test(route) || route.endsWith('/updates') || route.endsWith('/attendees')) return reply([]);
      qa.unexpected.push({ route, method }); return reply({}, 404);
    };
  }.toString()})();` });
  const open = async path => { await call('Page.navigate', { url: base + path }); };
  const textButton = label => `Array.from(document.querySelectorAll('[role="button"]')).find(el => el.textContent.trim() === ${JSON.stringify(label)})`;
  const pressText = async label => { const expression = textButton(label); await until(expression); await evaluate(`${expression}.click()`); };
  await open('/events/' + id(1) + '/group');
  await until("document.body.innerText.includes('Your groups')");
  await until("window.__qa.requests.some(request => request.route === '/outings/groups')");
  assert.equal(await evaluate("window.__qa.requests.some(request => request.route.includes('/safety-group'))"), false);
  console.log('PASS legacy event group entry opens permanent groups without calling the retired chat API');

  await open('/admin?role=user'); await until(`document.body.innerText.includes('Administrator access required')`); await delay(300);
  assert.equal(await evaluate(`window.__qa.requests.filter(v=>v.route.startsWith('/admin/')).length`), 0);
  await open('/admin?role=admin&section=verifications'); await until(textButton('Approve'));
  await pressText('Approve'); await until(textButton('Confirm')); await evaluate(`${textButton('Confirm')}.click();${textButton('Confirm')}.click()`);
  await until(`window.__qa.organizer.verificationStatus==='approved' && !${textButton('Confirm')}`);
  assert.equal(await evaluate(`window.__qa.writes.filter(v=>v.route.endsWith('/verification')).length`), 1);
  await capture('admin-operations');
  assert.deepEqual(await evaluate('window.__qa.unexpected'), []);
  console.log('PASS admin role gate and confirmation duplicate-tap protection');

  await open('/dashboard/events?role=organizer'); await until(`document.querySelector('[data-testid="organizer-dashboard"]') && document.body.innerText.includes('QA Night')`);
  await capture('organizer-dashboard-operations');
  assert.deepEqual(await evaluate('window.__qa.unexpected'), []);
  console.log('PASS organizer dashboard route, account and event loading');

  await open('/ticket-validation');await until('document.body.innerText.includes("QA Night")');
  assert.equal(await evaluate('!!document.querySelector("[data-testid=\\"scanner-panel\\"]")'),false,'An event must be chosen explicitly');
  await selectScannerEvent({evaluate,until,click},'00000000-0000-4000-8000-000000000001','QA Night');
  await until('document.querySelector("[data-testid=\\"scanner-panel\\"]")');
  const managementLinks = '[data-testid="scanner-tab-team"], [data-testid="scanner-tab-links"]';
  assert.equal(await evaluate(`!!document.querySelector('${managementLinks}')`), false, 'Scan-only staff cannot access the team or temporary-link screens');
  assert.equal(await evaluate('window.__qa.requests.filter(v=>v.route.endsWith("/staff")||v.route.endsWith("/quick-access")).length'),0,'Staff cannot load management data');
  const backToEvents='document.querySelector(\'[aria-label^="Change event"]\')';
  await until(backToEvents);await evaluate(backToEvents+'.click()');await until('document.querySelector("[data-testid=\\"validation-event-list\\"]")');
  assert.equal(await evaluate('!!document.querySelector("[aria-modal=\\"true\\"]")'),false,'The event picker is a page, not a blocking dropdown');
  await selectScannerEvent({evaluate,until,click},'00000000-0000-4000-8000-000000000001','QA Night');await until('document.querySelector("[data-testid=\\"scanner-panel\\"]")');
  const submitCode = async () => {
    await click('scanner-manual-toggle'); await until(`document.querySelector('[data-testid="scanner-code-input"]')`);
    await delay(350); // Wait for the scanner modal to reach the viewport.
    await input('scanner-code-input', 'a'.repeat(64));
    await until(`document.querySelector('[data-testid="scanner-validate"]').getAttribute('aria-disabled') !== 'true'`);
    await click('scanner-validate');
  };
  const returnToScan = async () => {
    await evaluate(`document.querySelector('[aria-label="Back"]').click()`);
    await until(`document.querySelector('[data-testid="scanner-manual-toggle"]')`);
  };
  await submitCode(); await until(`window.__qa.scanCount===1`);
  await until(`document.querySelector('[data-testid="scanner-result"]')?.textContent.includes('Access granted')`);
  await until(`document.querySelector('[data-testid="scanner-next"]').getAttribute('aria-disabled') !== 'true'`);
  await returnToScan();
  await submitCode(); await until(`window.__qa.scanCount===2`);
  await until(`document.querySelector('[data-testid="scanner-result"]')?.textContent.includes('Already scanned')`);
  await capture('scanner-operations');
  assert.deepEqual(await evaluate('window.__qa.unexpected'), []);
  console.log('PASS staff scanner loads without organizer role and submits ticket validation');
  for (const width of [390, 1024]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 }); await delay(150);
    await click('scanner-open-history'); await until(`document.querySelector('[data-testid="scanner-history-screen"]')`);
    await until(`document.querySelector('[data-testid="scanner-history-total"]')?.textContent==='1'`);
    const panel = await evaluate(`{const r=document.querySelector('[data-testid="scanner-history-screen"]').getBoundingClientRect();({x:r.x,width:r.width,height:r.height})}`);
    assert.ok(Math.abs(panel.width - width) < 1, 'Scan history is a full screen route');
    assert.ok(Math.abs(panel.height - 844) < 1, 'Scan history fills the viewport height');
    await capture('scanner-history-parity-' + width);
    await click('scanner-history-back');
    await until(`!document.querySelector('[data-testid="scanner-history-screen"]')`);
  }
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  console.log('PASS scanner selector, collapsed manual entry and responsive history page');
  await open('/ticket-validation?role=organizer');
  await selectScannerEvent({ evaluate, until, click }, '00000000-0000-4000-8000-000000000001', 'QA Night');
  await click('scanner-tab-team');
  await until(`document.querySelector('[data-testid="scanner-staff-list"]').textContent.includes('Gate staff')`);
  await returnToScan();
  await click('scanner-tab-links');
  await until(`document.querySelector('[role="button"][aria-label="Active from"]')`);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="scanner-management"]')`), true);
  await evaluate(`document.querySelector('[role="button"][aria-label="Active from"]').click()`); await until(`document.querySelector('[data-testid="editor-date-popover"]')`);
  await click('editor-date-done'); await until(`!document.querySelector('[data-testid="editor-date-popover"]')`);
  assert.equal(await evaluate(`document.body.innerText.includes('YYYY-MM-DDTHH:mm')`), false);
  console.log('PASS scanner management uses the shared calendar popover for access intervals');
  await until(`document.querySelector('[data-testid="scanner-staff-list"]').textContent.includes('Gate staff') && document.querySelector('[data-testid="scanner-access-list"]').textContent.includes('Revoked gate')`);
  await pressText('Create link'); await until(textButton('Copy'));
  assert.equal(await evaluate(`window.__qa.writes.filter(v=>v.route.endsWith('/quick-access')).length`), 1);
  await pressText('Copy'); await until(`document.body.innerText.includes('The link could not be copied automatically.')`);
  assert.equal(await evaluate(`document.body.innerText.includes('The quick-access link was copied.')`), false, 'Failed clipboard writes must not claim success');
  assert.deepEqual(await evaluate('window.__qa.copied'), []);
  await evaluate('window.__qa.clipboardFails=false'); await pressText('Copy');
  await until(`document.body.innerText.includes('The quick-access link was copied.')`);
  assert.equal(await evaluate(`document.body.innerText.includes('The link could not be copied automatically.')`), false, 'Retry clears the stale clipboard error');
  assert.deepEqual(await evaluate('window.__qa.copied'), ['https://spottr.ro/scan?token=' + 'q'.repeat(64)]);
  await capture('scanner-management-operations');
  assert.deepEqual(await evaluate('window.__qa.unexpected'), []);
  console.log('PASS scanner staff/access rows, link creation and clipboard denied/fallback/retry feedback');
  await open('/ticket-validation?role=organizer&mixedAccess=true');
  await selectScannerEvent({ evaluate, until, click }, id(1), 'QA Night');
  await click('scanner-tab-team'); await until(`document.querySelector('[data-testid="scanner-management"]')`);
  await evaluate(backToEvents+'.click()');
  await selectScannerEvent({ evaluate, until, click }, id(9), 'Assigned gate');
  await until(`document.querySelector('[data-testid="scanner-panel"]') && document.body.innerText.includes('Assigned gate')`);
  assert.equal(await evaluate(`!!document.querySelector('${managementLinks}')`), false, 'Organizer role does not imply management access to an assigned event');
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="scanner-management"]')`), false);
  assert.equal(await evaluate(`window.__qa.requests.filter(v=>v.route.includes('${id(9)}') && (v.route.endsWith('/staff') || v.route.endsWith('/quick-access'))).length`), 0);
  await evaluate(backToEvents+'.click()');
  await selectScannerEvent({ evaluate, until, click }, id(1), 'QA Night');
  await until(`document.querySelector('[data-testid="scanner-tab-team"]') && document.body.innerText.includes('QA Night')`);
  await click('scanner-tab-team'); await until(`document.querySelector('[data-testid="scanner-management"]')`);
  await evaluate(`window.__qa.validationEvents[0].canManage=false`);
  await until(`!document.querySelector('${managementLinks}') && document.querySelector('[data-testid="scanner-panel"]')`, 20000);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="scanner-management"]')`), false, 'Losing management permission during refetch returns to scanning');
  assert.deepEqual(await evaluate('window.__qa.unexpected'), []);
  console.log('PASS scanner management follows event permissions, including mixed access and permission changes');
  await open('/ticket-validation?ended=true');
  await selectScannerEvent({ evaluate, until, click }, id(1), 'QA Night');
  await until(`window.__qa.writes.some(v=>v.route.endsWith('/offline-sync'))`);
  await until(`JSON.parse(localStorage.getItem('spottr-native:scanner:v1:${id(2)}:${id(1)}')).scans[0].status==='synced'`);
  assert.equal(await evaluate(`JSON.parse(localStorage.getItem('spottr-native:scanner:v1:${id(2)}:${id(1)}')).revoked`), false);
  console.log('PASS ended event missing from live API still synchronizes its offline admissions');
  await open('/scan?token=' + 'a'.repeat(64)); await until(`document.querySelector('[data-testid="scanner-manual-toggle"]') && document.body.innerText.includes('QUICK A')`);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="scanner-open-history"], ${managementLinks}')`), false, 'Temporary access has no registry or team controls');
  await submitCode(); await until(`window.__qa.writes.some(v=>v.route.endsWith('/quick-access/validate'))`);
  await evaluate(`history.pushState({}, '', '/scan?token=${'b'.repeat(64)}');window.dispatchEvent(new PopStateEvent('popstate', {state:{}}))`);
  await until(`document.body.innerText.includes('QUICK B')`);
  await click('scanner-manual-toggle');
  await until(`document.querySelector('[data-testid="scanner-code-input"]') && !document.querySelector('[data-testid="scanner-code-input"]').readOnly`);
  await delay(2700);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="scanner-result"]')`), false, 'Previous quick link response cannot consume the new session UI');
  console.log('PASS switching quick links while validating releases old busy state and discards the old result');
  await open('/register?role=organizer'); await until(`document.querySelector('[data-testid="organizer-dashboard"]')`);
  await open('/register?role=admin'); await until(textButton('Verifications')); await pressText('Verifications'); await until(textButton('Approve'));
  await open('/register?role=user'); await until(`document.querySelector('[data-testid="tab-Profile"][aria-selected="true"]') && document.body.innerText.includes('Operations QA')`);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="auth-screen"]')`), false);
  console.log('PASS authenticated registration returns organizers, admins and users to their correct destination');
  assert.deepEqual(errors, [], 'No unhandled browser exceptions');
}).catch(error => { console.error(error); process.exitCode = 1; });
