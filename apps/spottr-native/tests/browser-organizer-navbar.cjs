// Regression for role-specific Profile destinations and animation continuity.
// Every request uses isolated fixtures; no real account or event is changed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');

withBrowser(async ({ base: local, call, evaluate, until, delay, capture, errors, click }) => {
  const base = process.env.SPOTTR_TEST_EXPO === "1" ? 'http://127.0.0.1:8083' : local;
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function bootstrap() {
    const originalFetch = window.fetch.bind(window);
    const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
    const role = new URL(location.href).searchParams.get('role') || 'organizer';
    const user = { id: id(1), username: 'Navbar QA', email: 'navbar@example.test', role, preferredLanguage: 'en', hasPassword: true, createdAt: '2026-01-01T00:00:00Z' };
    localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'navbar-role-fixture-only', user }));
    localStorage.setItem('spottr.home.city.v1', 'Bucuresti');
    localStorage.setItem('spottr:home-city', 'Bucuresti');
    sessionStorage.setItem('spottr:home-location-requested', '1');
    const qa = window.__navbarQA = { user, requests: [], writes: [], unexpected: [], me: false, samples: [], recording: false, frame: 0 };
    const event = { id: id(10), organizerId: user.id, title: 'Navbar fixture event', status: 'published', category: 'TECHNO', locationName: 'QA Club', city: 'Bucuresti', description: 'A fixture event used only by isolated navigation tests.', startTime: '2035-10-15T18:00:00Z', endTime: '2035-10-16T06:00:00Z', latitude: 44.432, longitude: 26.106, ticketTypes: [], lineup: [] };
    const profile = { userId: user.id, companyName: 'Navbar QA SRL', cui: 'RO123456', fiscalAddress: 'QA Address', verificationStatus: 'approved', isVerified: true, stripeChargesEnabled: true, stripePayoutsEnabled: true };
    window.fetch = async (url, options = {}) => {
      const parsed = new URL(String(url), location.href);
      if (!parsed.pathname.includes('/api/v1/')) {
        if (parsed.origin === location.origin) return originalFetch(url, options);
        throw new Error('Unexpected external fetch in isolated navbar regression');
      }
      const route = parsed.pathname.split('/api/v1')[1], method = options.method || 'GET';
      qa.requests.push({ route, method });
      if (method !== 'GET') qa.writes.push({ route, method });
      const reply = data => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } });
      if (route === '/admin/access') return reply({state:'unconfigured',environment:'test',permissions:[],role:''});
      if (route === '/wardrobe/mine') return reply({ deposits: [], staffAccess: false });
      if (route === '/users/me/home-genres') return reply({ genres: [] });
      if (route === '/diagnostics/errors') return new Response(null, { status: 204 });
      if (route === '/users/me') {
        if (new URL(location.href).searchParams.has('pending')) await new Promise(resolve => { qa.resolveMe = resolve; });
        qa.me = true; return reply(user);
      }
      if (route === '/events') return reply([event]);
      if (route === '/dashboard/events') return reply([]);
      if (route === '/events/' + event.id) return reply(event);
      if (route.startsWith('/dashboard/organizer/profile/') || route === '/dashboard/stripe/status') return reply(profile);
      if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
      if (route.endsWith('/social')) return reply({ goingCount: 0, interestedCount: 0 });
      if (route === '/users/me/billing-details') return reply({ details: null });
      if (/^\/(users\/me\/(saved-events|hidden-categories|tickets|orders)|promotions\/active|friends|friends\/requests|feed|profiles\/search|dashboard\/ticket-validation\/events)$/.test(route) || route.endsWith('/attendees') || route.endsWith('/updates')) return reply([]);
      qa.unexpected.push({ route, method }); return reply([]);
    };
    const ids = new WeakMap(); let nextId = 0;
    const nodeId = node => { if (!ids.has(node)) ids.set(node, ++nextId); return ids.get(node); };
    const visible = node => {
      if (!node) return false;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight && getComputedStyle(node).visibility !== 'hidden';
    };
    qa.visible = testID => Array.from(document.querySelectorAll('[data-testid="' + testID + '"]')).some(node => {
      if (!visible(node)) return false;
      const r = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(Math.max(1, r.x) + Math.min(24, r.width / 2), Math.max(1, r.y) + Math.min(36, r.height / 2)));
    });
    qa.bar = () => Array.from(document.querySelectorAll('[data-testid="tab-bar"]')).reverse().find(node => {
      if (!visible(node)) return false;
      const r = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(r.right - 30, r.y + r.height / 2));
    });
    qa.read = () => {
      const bar = qa.bar(), indicator = bar?.querySelector('[data-testid="tab-indicator"]');
      if (!bar || !indicator) return { t: performance.now(), missing: true, path: location.pathname };
      const r = indicator.getBoundingClientRect(), b = bar.getBoundingClientRect();
      // CSS animation geometry belongs to the document's current frame. A
      // performance.now() read after a slow layout can mislabel that geometry
      // by tens of milliseconds, then falsely report a jump on the next frame.
      return { t: Number(document.timeline.currentTime ?? performance.now()), sampledAt: performance.now(), x: r.x - b.x, width: r.width, node: nodeId(indicator), path: location.pathname, studio: qa.visible('studio-flow'), profile: qa.visible('profile-list'), selected: bar.querySelector('[aria-selected="true"]')?.dataset.testid };
    };
    qa.start = () => {
      cancelAnimationFrame(qa.frame); qa.samples = [qa.read()]; qa.recording = true;
      const tick = () => { if (!qa.recording) return; qa.samples.push(qa.read()); qa.frame = requestAnimationFrame(tick); };
      qa.frame = requestAnimationFrame(tick);
    };
    qa.stop = () => { qa.recording = false; cancelAnimationFrame(qa.frame); qa.samples.push(qa.read()); return qa.samples; };
  }.toString()})();` });

  const results = [], failures = [];
  const open = async url => {
    await call('Page.navigate', { url: base + url });
    await until('window.__navbarQA?.me && window.__navbarQA.bar()', 60000);
    await delay(500);
  };
  const press = async name => {
    const point = await evaluate(`{const el=window.__navbarQA.bar().querySelector('[data-testid="tab-${name}"]'),r=el.getBoundingClientRect();({x:r.x+r.width/2,y:r.y+r.height/2})}`);
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  };
  const check = (condition, message) => { if (!condition) failures.push(message); };
  const analyze = (label, samples, expectedTab) => {
    const present = samples.filter(sample => !sample.missing), first = present[0], last = present.at(-1);
    check(samples.length >= 6, label + ': record enough animation frames');
    check(present.length === samples.length, label + ': navbar must remain visible throughout route transition');
    // Separate native stack scenes own their own navbar views, so modals cover
    // them correctly. They share motion state: judge visual continuity below,
    // not DOM identity between Home and Profile. Sheet DOM identity is tested
    // separately in browser-navbar-sheets.cjs.
    check(last?.selected === 'tab-' + expectedTab, label + ': final active icon is ' + expectedTab);
    const distance = Math.abs((last?.x ?? 0) - (first?.x ?? 0));
    if (distance > 30) {
      const low = Math.min(first.x, last.x), high = Math.max(first.x, last.x);
      const intermediate = present.filter(sample => sample.x > low + 4 && sample.x < high - 4);
      check(intermediate.length >= 3, label + ': indicator traverses intermediate positions, not an immediate jump');
      for (let index = 1; index < present.length; index++) {
        const previous = present[index - 1], current = present[index], dt = current.t - previous.t;
        const limit = Math.max(48, distance * Math.min(0.9, 4 * dt / 320));
        check(Math.abs(current.x - previous.x) <= limit, label + ': no discontinuity across route boundary (' + Math.round(Math.abs(current.x - previous.x)) + 'px in ' + Math.round(dt) + 'ms)');
      }
    }
    results.push({ label, samples, intermediateFrames: distance > 30 ? present.filter(sample => sample.x > Math.min(first.x, last.x) + 4 && sample.x < Math.max(first.x, last.x) - 4).length : null });
  };
  const transition = async (label, target, expectedPage) => {
    await evaluate('window.__navbarQA.start()'); await press(target); await delay(550);
    const samples = await evaluate('window.__navbarQA.stop()');
    analyze(label, samples, target);
    check(await evaluate(`window.__navbarQA.visible(${JSON.stringify(expectedPage)})`), label + ': expected destination ' + expectedPage);
    await capture('organizer-navbar-' + label);
    console.log(label, JSON.stringify({ start: samples[0], end: samples.at(-1), distinctNodes: [...new Set(samples.filter(s=>!s.missing).map(s=>s.node))], frames: samples.length }));
  };

  await open('/?role=organizer');
  await evaluate(`window.__navbarQA.home=document.querySelector('[data-testid="home-list"]'); true`);
  const enterStudio = async () => {
    await until("window.__navbarQA?.visible('flow-tab-home')");
    check(await evaluate("!!window.__navbarQA.bar()?.querySelector('[data-testid=flow-tab-home]') && !window.__navbarQA.visible('tab-Profile')"), 'Only the Studio bar is available in the workspace');
    check(!await evaluate("window.__navbarQA.visible('profile-list')"), 'Organizer does not land on the user profile');
  };
  const exitStudio = async () => {
    await click('flow-tab-studio');
    await until("window.__navbarQA.visible('flow-hub')");
    // Account actions follow the settings list and may start below the fold.
    await evaluate("document.querySelector('[data-testid=flow-profile-close]').scrollIntoView({block:'center'})");
    await until("window.__navbarQA.visible('flow-profile-close')");
    check(await evaluate("document.querySelector('[data-testid=flow-profile-close]').textContent.includes('Back to SPOTTR')"), 'Studio profile offers a direct return to SPOTTR');
    await click('flow-profile-close');
    await until("window.__navbarQA.visible('home-list') && window.__navbarQA.bar()");
    check(await evaluate("JSON.parse(localStorage.getItem('spottr-native.session.v1')).user.id === window.__navbarQA.user.id"), 'Returning keeps the same signed-in account');
  };
  const openStudioFromProfile = async () => {
    await until("window.__navbarQA.visible('profile-studio')");
    check(await evaluate("window.__navbarQA.visible('profile-admin') === (window.__navbarQA.user.role === 'admin')"), 'Admin shortcut follows the current role');
    await click('profile-studio');
  };
  await press('Profile');
  await openStudioFromProfile();
  await enterStudio();
  await exitStudio();

  await call('Page.navigate', { url: base + '/?role=organizer&pending=1' });
  await until('window.__navbarQA?.resolveMe && window.__navbarQA.bar()'); await delay(100);
  await evaluate('window.__navbarQA.start()'); await press('Profile'); await delay(75);
  await evaluate('window.__navbarQA.resolveMe()'); await until('window.__navbarQA.me'); await delay(650);
  await evaluate("window.__navbarQA.stop()");
  await openStudioFromProfile();
  await enterStudio();
  await capture('organizer-navbar-session-hydration');

  await call('Page.navigate', { url: base + '/?role=organizer&pending=1' });
  await until('window.__navbarQA?.resolveMe && window.__navbarQA.bar()'); await delay(100);
  await press('Profile'); await delay(35); await press('Home'); await evaluate('window.__navbarQA.resolveMe()'); await until('window.__navbarQA.me'); await delay(600);
  check(await evaluate(`window.__navbarQA.bar()?.querySelector('[aria-selected="true"]')?.dataset.testid==='tab-Home' && window.__navbarQA.visible('home-list')`), 'Home tapped during hydration cancels the earlier pending Profile intent');
  check(!await evaluate(`window.__navbarQA.visible('studio-flow')`), 'Late account resolution does not override the latest Home tap');

  // A legacy URL uses the same workspace. Its independent bar owns all three tabs.
  await call('Page.navigate', { url: base + '/dashboard?role=organizer' });
  await enterStudio();
  await evaluate("window.__navbarQA.studioDock = window.__navbarQA.bar(); true");
  await click('flow-tab-events');
  for (const filter of ['drafts', 'past']) {
    await click('studio-tab-' + filter);
    await until(`document.querySelector('[data-testid="studio-tab-${filter}"][aria-selected="true"]')`);
  }
  for (const name of ['studio', 'events', 'home', 'studio', 'home']) await click('flow-tab-' + name);
  await until("window.__navbarQA.visible('flow-home-empty')");
  check(await evaluate("window.__navbarQA.studioDock === window.__navbarQA.bar()"), 'The same Studio dock survives rapid tab changes');
  check(await evaluate("window.__navbarQA.bar()?.querySelector('[aria-selected=true]')?.dataset.testid === 'flow-tab-home'"), 'Studio selects the final requested page');
  check(!await evaluate("window.__navbarQA.visible('auth-screen')"), 'Rapid tab changes never open Auth');
  await capture('organizer-navbar-rapid-interruptions');
  await exitStudio();
  assert.deepEqual(await evaluate('window.__navbarQA.writes'), [], 'Navbar navigation does not mutate data');
  assert.deepEqual(await evaluate('window.__navbarQA.unexpected'), [], 'Fixtures cover Studio navigation');

  // Explicit ticket/account links are intentional consumer-stack destinations,
  // even for organizers. Studio opens from the profile shortcut.
  await call('Page.navigate', { url: base + '/users/me/tickets?role=organizer' });
  await until(`window.__navbarQA?.me && window.__navbarQA.visible('tickets-page')`);
  check(!await evaluate(`!!window.__navbarQA.bar()`), 'Organizer ticket deep link hides the navbar');
  await evaluate(`document.querySelector('[data-testid="account-back"]').click()`);
  await until(`window.__navbarQA.visible('profile-list')`);
  check(await evaluate(`window.__navbarQA.bar()?.querySelector('[aria-selected="true"]')?.dataset.testid==='tab-Profile'`), 'Returning from tickets restores Profile highlighted');
  check(!await evaluate(`window.__navbarQA.visible('studio-flow')`), 'Account Back keeps the intentional Profile destination');
  await openStudioFromProfile();
  await enterStudio();

  await open('/?role=user');
  await transition('ordinary-user-profile', 'Profile', 'profile-list');
  check(await evaluate("!document.querySelector('[data-testid=profile-studio],[data-testid=profile-admin]')"), 'Attendees see neither workspace');
  check(!await evaluate(`window.__navbarQA.visible('studio-flow')`), 'Ordinary user still opens the consumer profile');
  await transition('ordinary-user-home', 'Home', 'home-list');
  await transition('ordinary-user-profile-again', 'Profile', 'profile-list');
  await evaluate(`window.__navbarQA.consumer=document.querySelector('[data-testid="profile-list"]'); true`);

  // Changing the system preference while mounted must also stop navbar motion.
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await delay(150);
  await evaluate('window.__navbarQA.start()'); await press('Home'); await delay(450);
  const reduced = await evaluate('window.__navbarQA.stop()');
  const reducedPresent = reduced.filter(sample => !sample.missing);
  check(reducedPresent.length === reduced.length, 'Reduced motion keeps the navbar visible');
  check(reducedPresent.at(-1)?.selected === 'tab-Home', 'Reduced motion still navigates to the selected tab');
  const reducedStart = reducedPresent[0]?.x, reducedEnd = reducedPresent.at(-1)?.x;
  // The edge hit areas extend past the icons. Measure the artwork itself.
  const homeCenter = await evaluate(`{
    const bar = window.__navbarQA.bar(), home = bar.querySelector('[data-testid="tab-Home"] svg').getBoundingClientRect();
    home.x + home.width / 2 - bar.getBoundingClientRect().x;
  }`);
  check(Math.abs(reducedEnd + reducedPresent.at(-1)?.width / 2 - homeCenter) < 1,
    'Reduced motion aligns the capsule with the rendered Home icon');
  check(reducedPresent.every(sample => Math.abs(sample.x - reducedStart) < 1 || Math.abs(sample.x - reducedEnd) < 1), 'Reduced motion jumps to the target without intermediate animation');
  results.push({ label: 'reduced-motion', samples: reduced });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await delay(150);
  await transition('motion-restored-profile', 'Profile', 'profile-list');
  check(await evaluate(`window.__navbarQA.consumer===document.querySelector('[data-testid="profile-list"]')`), 'User Profile remains mounted across visits');

  await open('/?role=admin');
  await transition('administrator-profile', 'Profile', 'profile-list');
  await transition('administrator-home', 'Home', 'home-list');
  await transition('administrator-profile-again', 'Profile', 'profile-list');
  await openStudioFromProfile();
  await enterStudio();
  await click('flow-tab-studio');
  await click('flow-profile-actions');
  await delay(450);
  await click('flow-profile-admin');
  await until("window.__navbarQA.visible('admin-profile')");
  check(!await evaluate(`window.__navbarQA.visible('studio-flow')`), 'Administration shortcut returns from Studio to Admin');

  check((await evaluate('window.__navbarQA.unexpected')).length === 0, 'Ordinary account fixtures cover all API requests');
  check(await evaluate("window.__navbarQA.writes.every(r => r.route === '/admin/access' && r.method === 'POST')"), 'Only the admin session check may POST');
  fs.writeFileSync(path.join(__dirname, '../artifacts/organizer-navbar-motion.json'), JSON.stringify({ results, failures }, null, 2));
  assert.deepEqual(errors, [], 'No unhandled browser exceptions');
  assert.deepEqual(failures, [], 'Role-aware navbar routing and animation regressions');
  console.log('PASS cold organizer destination, Studio tab returns, interruptible indicator motion and ordinary user behavior');
}).catch(error => { console.error(error); process.exitCode = 1; });
