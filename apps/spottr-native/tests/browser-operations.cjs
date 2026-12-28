// Exercises the exported app with isolated, simulated accounts and API only.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

withBrowser(async ({ base, call, evaluate, until, click, input, delay, capture, errors }) => {
  await call("Network.enable");
  await call("Network.setBlockedURLs",{urls:["https://*","http://localhost:8080/*","http://127.0.0.1:8080/*"]});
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
    if(query.has("planning")){
      event.startTime=new Date(Date.now()+3600000).toISOString();
      event.endTime=new Date(Date.now()+7*3600000).toISOString();
      event.accessStartsAt=event.startTime;
      event.accessEndsAt=event.endTime;
    }
    if (query.has('ended')) {
      // A distinct event prevents a newer encrypted record from intentionally
      // taking precedence over the legacy migration fixture.
      event.id=id(77);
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
      if(route==="/admin/access") return reply({state:"verified",environment:"test",permissions:["verifications","overview"],expires:"2099-01-02T00:00:00Z"});
      if(route==="/wardrobe/events")return reply([]);
      if(route==="/wardrobe/events/"+id(1))return reply({eventId:id(1),canManage:true,staff:[]});
      if(route.endsWith("/tickets/stream"))return reply({},503);
      if(route.endsWith("/presence"))return reply({});
      if(route.endsWith("/operations"))return reply({eventId:id(1),asOf:new Date().toISOString(),scans:{totalTickets:2,totalScanned:0,byType:[],minutes:[],invitations:{issued:0,used:0}},cloakroom:{},social:{}});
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
          return reply({ url: 'https://spottr.ro/scan#token=' + 'q'.repeat(64) });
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

  const el=id=>'document.querySelector(\'[data-testid="'+id+'"]\')';
  const text=value=>until("document.body.innerText.includes("+JSON.stringify(value)+")");
  const submit=async()=>{
    await until(el("flow-manual-code"));
    await delay(400);
    await input("flow-manual-code","a".repeat(64));await delay(250);
    await click("flow-verify");
  };
  await open('/dashboard/events?role=organizer');
  await until(el("studio-flow"));await text("QA Night");
  await capture('organizer-dashboard-operations');
  console.log("PASS organizer dashboard URL opens Studio with its events");

  await open("/ticket-validation?mixedAccess=true");
  const selected="flow-shift-scanner-"+id(1);
  await until(el(selected));await delay(600);await click(selected);
  await until(el("flow-camera-page"));
  const management='[data-testid="flow-team-gate"],[data-testid="flow-gate-link"],[data-testid="team-grant"]';
  assert.equal(await evaluate('!!document.querySelector(\''+management+'\')'),false);
  assert.equal(await evaluate('window.__qa.requests.filter(v=>v.route.endsWith("/staff")||v.route.endsWith("/quick-access")).length'),0);
  await click("flow-camera-back");await until(el(selected));
  await click(selected); await submit();await text("Access granted");
  await click("flow-camera-next");await submit();await text("Already used");
  await capture("scanner-operations");
  await click("flow-camera-next");await click("flow-camera-count");await until(el("scanner-history-screen")); await until(el("scanner-history-total")+'.textContent==="1"');
  await capture("scanner-history-parity-390");
  await click("scanner-history-back");await until(el("flow-camera-page"));
  await call("Emulation.setDeviceMetricsOverride",{width:1024,height:844,deviceScaleFactor:1,mobile:false});
  await delay(600);await click("flow-camera-find");await until(el("studio-admission-lookup"));
  await capture("scanner-history-parity-1024");await click("studio-lookup-close");
  await call("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  console.log("PASS assigned staff selection, manual submission, duplicate and responsive registry");

  await open("/studio/team?role=organizer&planning&eventId="+id(1));
  await text("Gate staff"); await click("team-links-tab"); await text("Revoked gate");
  await click("flow-team-gate"); await until(el("flow-gate-name")); await delay(750);
  await input("flow-gate-name","Main entrance");await delay(450);await click("flow-team-gateMake");
  await until(el("flow-team-gateQR"));await click("flow-team-gateQR");
  assert.equal(await evaluate('window.__qa.writes.filter(v=>v.route.endsWith("/quick-access")).length'),1);
  await capture("scanner-management-operations");
  await click("flow-team-gateCopy");await delay(600);
  assert.equal(await evaluate("!!"+el("flow-team-gateCopied")),false);
  assert.deepEqual(await evaluate('window.__qa.copied'),[]);
  await evaluate("window.__qa.clipboardFails=false");await click("flow-team-gateCopy");
  await until(el("flow-team-gateCopied"));
  assert.deepEqual(await evaluate("window.__qa.copied"),["https://spottr.ro/scan#token="+"q".repeat(64)]);
  console.log("PASS Studio team grant QR, denied clipboard, retry and exact link");

  await open("/studio/scanner?role=organizer&mixedAccess");
  await until(el("gate-event-"+id(9)));await delay(700);await click("gate-event-"+id(9));
  await until(el("flow-camera-page"));await text("Assigned gate");
  assert.equal(await evaluate('!!document.querySelector(\''+management+'\')'),false);
  assert.equal(await evaluate('window.__qa.requests.filter(r=>r.route.includes("'+id(9)+'")&&(r.route.endsWith("/staff")||r.route.endsWith("/quick-access"))).length'),0);
  await evaluate("window.__qa.validationEvents.pop()");
  await until("!"+el("flow-manual-code"),20000);
  console.log("PASS event authority checked independently of organizer role and after permission loss");

  await open('/ticket-validation?ended=true');
  await until(el("flow-shift-pending-"+id(77)));await click("flow-shift-pending-"+id(77));
  await until('window.__qa.writes.some(v=>v.route.endsWith("/offline-sync"))');
  await until('!localStorage.getItem("spottr-native:scanner:v1:'+id(2)+':'+id(77)+'")');
  console.log('PASS ended event pending scans synced and legacy credential storage cleared');

  await open("/scan#token="+"a".repeat(64));await text("Quick a");await submit();
  await until('window.__qa.writes.some(v=>v.route.endsWith("/quick-access/validate"))');
  await evaluate('location.hash="token="+"b".repeat(64)');
  await text("Quick b");await delay(2700);
  assert.equal(await evaluate("!!"+el("scanner-result")),false);
  assert.equal(await evaluate("!!"+el("flow-camera-find")),false);
  console.log("PASS switching grants discards the previous response");
  await open('/register?role=organizer'); await until(el("studio-flow"));
  await open('/register?role=admin'); await pressText('More'); await pressText('Verifications'); await until(textButton('Approve'));
  await open('/register?role=user'); await until(`document.querySelector('[data-testid="tab-Profile"][aria-selected="true"]') && document.body.innerText.includes('Operations QA')`);
  assert.equal(await evaluate(`!!document.querySelector('[data-testid="auth-screen"]')`), false);
  console.log('PASS authenticated registration returns organizers, admins and users to their correct destination');
  assert.deepEqual(errors, [], 'No unhandled browser exceptions');
}).catch(error => { console.error(error); process.exitCode = 1; });
