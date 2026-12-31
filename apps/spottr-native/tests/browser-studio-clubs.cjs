// Real organizer Studio with synthetic membership and event responses, no remote writes.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');

function setup(rooms) {
  // The Next dev toolbar otherwise sits directly on the last tab at phone widths.
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = 'nextjs-portal {display:none!important}';
    document.head.appendChild(style);
  });
  const local = window.fetch.bind(window);
  const mode = new URLSearchParams(location.search).get('qa') || 'owner';
  const user = {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'Venue QA',
    preferredLanguage: mode === 'claim-ro' ? 'ro' : 'en',
    email: 'venue@example.invalid',
    hasPassword: true,
    createdAt: '2026-01-01T00:00:00Z',
    role: ['personal', 'pending'].includes(mode) ? 'user' : 'organizer',
  };
  const venue = {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Atelier Nocturn',
    city: 'București',
    address: 'Strada Test 7',
    category: 'Club',
    latitude: rooms?.anchor.latitude ?? 44.43,
    longitude: rooms?.anchor.longitude ?? 26.09,
    status: 'active',
    locationRevision: 1,
    revision: 1,
    description: '',
    floor: '',
    directions: '',
  };
  const role = mode === 'designer' ? 'designer' : mode === 'manager' ? 'manager' : 'owner';
  const event = {
    id: '33333333-3333-4333-8333-333333333333',
    organizerId: user.id,
    title: 'Previous edition',
    status: 'completed',
    category: 'House',
    description: 'A previous edition used as a template.',
    locationName: 'Old place',
    city: 'Oradea',
    googlePlaceId: 'ChIJ-test',
    latitude: 47,
    longitude: 21,
    startTime: '2025-01-10T10:00:00Z',
    endTime: '2025-01-10T20:00:00Z',
    vibe: 'Energetic',
    vatPercentage: 21,
    organizerAbsorbsServiceFee: false,
    ticketTypes: [],
    lineup: [],
    stats: { totalTicketsSold: 0, totalTicketsScanned: 0, totalRevenueRon: 0 },
  };
  if (mode === 'anonymous') {
    localStorage.removeItem('pulse_token');
    localStorage.removeItem('spottr-native.session.v1');
  } else {
    localStorage.setItem('pulse_token', 'qa-venue');
    localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'qa-venue', user }));
  }
  localStorage.setItem('spottr.home.city.v1', 'Bucuresti');
  localStorage.setItem('spottr:home-city', 'Bucuresti');
  sessionStorage.setItem('spottr:home-location-requested', '1');
  localStorage.setItem('i18nextLng', user.preferredLanguage);
  window.venueQA = { requests: [], writes: [], claims: [] };
  window.fetch = async (input, options = {}) => {
    const url = new URL(input.url || input, location.origin);
    const path = url.pathname.split('/api/v1')[1];
    if (!path && (url.origin === location.origin || (rooms && url.origin === 'https://tiles.openfreemap.org' && (!options.method || options.method === 'GET')))) return local(input, options);
    const reply = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    if (path) window.venueQA.requests.push(path);
    if (path === '/users/me/venues' && url.searchParams.get('summary') === 'true') window.venueQA.summary = true;
    if (options.method === 'POST' && path?.includes('venues')) window.venueQA.writes.push(path);
    if (rooms && path === '/users/me/venues' && options.method === 'POST') {
      const body = JSON.parse(options.body);
      if (body.action !== 'draft' || body.venueId !== venue.id) return reply({}, 400);
      window.venueQA.last = body;
      rooms = body.design;
      return reply({ id: venue.id, revision: body.revision + 1 });
    }
    if (path === '/users/me' || path === '/auth/me')
      return mode === 'anonymous' ? reply({}, 401) : reply(user);
    if (path === '/dashboard/events') return reply([event]);
    if (path === '/dashboard/events/' + event.id) return reply(event);
    if (mode.startsWith('claim-') && path === '/venues')
      return reply({ items: [{ ...venue, status: 'unclaimed' }], management: true, selection: true });
    if (mode.startsWith('claim-') && path === '/users/me/venues' && options.method === 'POST') {
      const body = JSON.parse(options.body);
      window.venueQA.last = body;
      window.venueQA.claims = [{
        id: 'claim', proposal: body.profile, venueId: venue.id, status: body.action === 'claim' ? 'needs_info' : 'pending',
        reason: body.action === 'claim' ? 'QA page?' : '', channel: body.channel, relation: body.relation,
        contact: body.contact, revision: 3, kind: 'claim',
      }];
      return reply({id:'claim', status:'pending', revision:3});
    }
    if (mode.startsWith('claim-') && path === '/users/me/venues')
      return reply({userId:user.id, organizer:user.role, memberships:[], claims:window.venueQA.claims,
        invitations:[], partnerships:[], selection:true, management:true});
    if (path === '/users/me/venues')
      return reply({
        userId: user.id,
        organizer: user.role,
        memberships: ['pending', 'ordinary', 'personal'].includes(mode) ? [] : [{ role, venue }],
        selection: true,
        management: true,
        hasApplications: mode === 'pending',
        claims:
          mode === 'pending' && !url.searchParams.has('summary')
            ? [{ id: 'one', proposal: venue, status: 'pending', reason: '' }]
            : [],
        invitations: [],
        partnerships: [],
      });
    if (path === '/users/me/venues/' + venue.id)
      return reply({
        venue,
        role,
        requests: [],
        pending: 0,
        team: [{ id: user.id, role, name: user.username, kind: 'member' }],
        partners: [],
        draft: rooms ?? undefined,
        designRevision: rooms ? 1 : 0,
        versions: [],
      });
    if (path === '/venues') return reply({ items: [], management: true });
    if (path === '/venues/' + venue.id) return reply({ ...venue, events: [] });
    if (path === '/wardrobe/mine') return reply({ deposits: [], staffAccess: false });
    if (path === '/users/me/home-genres') return reply({ genres: [] });
    if (path === '/notifications') return reply({ items: [], unreadCount: 0 });
    if (path === '/users/me/billing-details') return reply({ details: null });
    if (path?.startsWith('/dashboard/organizer/profile/') || path === '/dashboard/stripe/status')
      return reply({ userId: user.id, companyName: 'QA', verificationStatus: 'approved', isVerified: true });
    return reply([]);
  };
}

withBrowser(
  async ({ base, call, evaluate, until, errors, capture, delay, input, onCDPEvent }) => {
    const next = !!process.env.STUDIO_CLUBS_URL;
    const origin = process.env.STUDIO_CLUBS_URL || process.env.STUDIO_EXPO_URL || base;
    assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
    await call('Network.enable');
    const tiles = process.argv.includes('--rooms') && process.argv.includes('--tiles');
    if (tiles) {
      onCDPEvent(({ method, params }) => {
        if (method !== 'Fetch.requestPaused') return;
        const { requestId, request } = params;
        const allowed = request.method === 'GET' && new URL(request.url).origin === 'https://tiles.openfreemap.org';
        void call(allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest', allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
      });
      await call('Fetch.enable', { patterns: [{urlPattern:'https://*'}] });
    }
    await call('Network.setBlockedURLs', {
      urls: [...(tiles ? [] : ['https://*']), 'http://localhost:8080/*', 'http://127.0.0.1:8080/*'],
    });
    const rooms = process.argv.includes('--rooms') ? {
      ...require('../../../api/internal/venues/testdata/venue_v2.json'),
      placement: 'roof', level: 2, decor: ['tables'],
      zones: [{ id: 'patio', kind: 'roof', level: 3, whole: true, polygons: [] }],
    } : null;
    await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + setup.toString() + ')(' + JSON.stringify(rooms) + ')' });
    async function size(width, height = 844) {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
      await delay(240);
    }
    const go = async (path, mode) => {
      await call('Page.navigate', { url: origin + path + (path.includes('?') ? '&' : '?') + 'qa=' + mode });
      await delay(400);
    };
    const node = (id) =>
      `[...document.querySelectorAll('[data-testid="${id}"]')].reverse().find(el=>el.offsetWidth && !el.closest('[aria-hidden=true]'))`;
    const visible = (id) => node(id) + '?.getBoundingClientRect().width';
    const title = (text) => 'document.body?.innerText.includes(' + JSON.stringify(text) + ')';
    async function press(id) {
      await until(visible(id));
      await evaluate(node(id) + '.scrollIntoView({block:"center",behavior:"instant"})');
      await delay(140);
      const point = await evaluate(
        `(()=>{const el=${node(id)},r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2; return {x,y,ok:el.contains(document.elementFromPoint(x,y))}})()`,
      );
      assert.ok(point.ok, id + ' is covered');
      for (const type of ['mousePressed', 'mouseReleased'])
        await call('Input.dispatchMouseEvent', {
          type,
          x: point.x,
          y: point.y,
          button: 'left',
          clickCount: 1,
        });
    }
    const shot = async (label) => {
      await delay(320);
      assert.ok(
        await evaluate('document.documentElement.scrollWidth <= innerWidth+1'),
        'horizontal overflow',
      );
      await capture('club-studio-' + (next ? 'next' : 'expo') + '-' + label);
    };
    await size(390);
    if (process.argv.includes('--claims')) {
      for (const language of ['ro', 'en']) {
        await go('/clubs', 'claim-' + language);
        const row = 'venue-club-22222222-2222-4222-8222-222222222222';
        await until(visible(row), 45000);
        await press(row);
        await until(visible('club-submit'));
        assert.equal(await evaluate(node('club-input-contact') + '.value'), 'venue@example.invalid');
        assert.equal(await evaluate(node('club-input-channel') + '.value'), '');
        assert.equal(await evaluate('document.body.innerText.includes("44.43")'), false);
        const role = language === 'ro' ? 'Proprietar' : 'Owner';
        await evaluate(`[...document.querySelectorAll('button,[role=button]')].find(el=>el.innerText.trim()===${JSON.stringify(role)}).click()`);
        await input('club-input-channel', 'https://club.example.test');
        await shot('claim-' + language);
        if (language === 'ro') {
          for (const width of [834, 1370]) {
            await size(width);
            await until(visible('club-submit'));
            assert.equal(await evaluate(node('club-input-channel') + '.value'), 'https://club.example.test');
            await shot('claim-' + width);
          }
          await size(390);
        }
        await press('club-submit');
        await until('venueQA.writes.length === 1 && ' + visible(row));
        assert.equal(await evaluate('venueQA.last.action'), 'claim');
        assert.equal(await evaluate('venueQA.last.profile.latitude'), 44.43);
        assert.equal(await evaluate('venueQA.last.profile.longitude'), 26.09);
        assert.equal(await evaluate('venueQA.last.relation'), role);
        await press(row);
        await until(visible('club-submit'));
        await until(title('QA page?'));
        assert.equal(await evaluate(node('club-input-channel') + '.value'), 'https://club.example.test');
        await input('club-input-channel', 'https://new.example.test');
        await press('club-submit');
        await until('venueQA.writes.length === 2 && ' + visible(row));
        assert.equal(await evaluate('venueQA.last.action'), 'resubmit');
        assert.equal(await evaluate('venueQA.last.revision'), 3);
        assert.equal(await evaluate('venueQA.last.relation'), role);
        assert.equal(await evaluate('venueQA.last.channel'), 'https://new.example.test');
      }
      assert.deepEqual(errors.filter(e => !/props.pointerEvents|React DevTools|Failed to load resource|favicon/.test(e)), []);
      console.log('PASS',next?'Next':'Expo Web','RO + EN claim, exact inherited pin, needs_info, resubmit');
      return;
    }
    await go('/users/me', 'owner');
    await until(visible('profile-studio'));
    assert.ok(!(await evaluate(visible('profile-club-access'))));
    await press('profile-studio');
    const account = next ? 'studio-studio' : 'flow-tab-studio';
    await until(visible(account), 45000);
    for (const name of next
      ? ['studio-home', 'studio-events', 'studio-scan-tab']
      : ['flow-tab-home', 'flow-tab-events', 'flow-tab-scan']) {
      assert.ok(await evaluate(visible(name)), name);
    }
    assert.ok(await evaluate('venueQA.requests.includes("/dashboard/events")'));
    await press(account);
    await until(visible('club-team'));
    await until(title('Atelier Nocturn'));
    await shot('phone');
    await size(834);
    await until(visible('club-design'));
    await shot('tablet');
    await size(1370);
    await shot('desktop');
    await press('club-design');
    if (rooms) {
      const button = (label) => `[...document.querySelectorAll('button,[role=button],[role=tab],[role=switch]')].find(el=>el.offsetWidth && el.innerText.trim().startsWith(${JSON.stringify(label)}))`;
      const choose = async (label) => {
        await until(button(label));
        await evaluate(button(label) + '.click()');
      };
      await choose('Decor');
      if (tiles) await delay(2400);
      await choose('Tables 02');
      await choose('Duplicate');
      await until('venueQA.last?.design?.schemaVersion === 3');
      const items = await evaluate('venueQA.last.design.appearance.objects');
      assert.ok(items.length >= 4);
      assert.equal(new Set(items.map(item => item.id)).size, items.length);
      assert.equal(await evaluate('venueQA.last.designSchemaVersion'), 3);
      await choose('Lock');
      await until('venueQA.last.design.appearance.objects.some(o=>o.locked)');
      assert.equal(await evaluate('venueQA.last.design.appearance.objects.find(o=>o.locked).id'), items.at(-1).id);
      for (const [width, height] of [[1366,768],[1440,900],[360,800],[390,844],[430,932],[844,390]]) {
        await size(width, height);
        await until(visible('venue-editor-map'));
        assert.equal(await evaluate('document.querySelectorAll("[data-testid=venue-editor-map]").length'), 1);
        await shot('roof-' + width);
      }
      await choose('Done');
      await evaluate("document.querySelector('[aria-label=Back]').click()");
      await until(visible('club-design'));
      await press('club-design');
      await choose('Decor');
      await until(title('Locked'));
      assert.deepEqual(errors.filter(e => !/props.pointerEvents|React DevTools|Failed to load resource|favicon/.test(e)), []);
      console.log('PASS',next?'Next':'Expo Web','roof, second table, duplicate, lock, draft and reopen at 6 sizes');
      return;
    }
    await until('venueQA.requests.some(p=>p.startsWith("/users/me/venues/")) && ' + title('Pin only'));
    await until('!' + visible('club-team'));
    // Keep the editor mounted while rotating. A phone-width parent used to
    // leave just 190px for the map beside a desktop-sized inspector.
    for (const width of [1920, 1024, 834, 390, 1370]) {
      await size(width);
      const mapWidth = visible('venue-editor-map');
      await until(`(${mapWidth} ?? 0) >= innerWidth * ${width >= 1024 ? 0.5 : 0.85}`);
      assert.equal(await evaluate('document.querySelectorAll("[data-testid=venue-editor-map]").length'), 1);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
      assert.ok(await evaluate(title('Pin only')));
    }
    await evaluate("document.querySelector('[aria-label=Back]').click()");
    await until(visible('club-team'));
    await until('!(' + visible('venue-editor-map') + ')');
    assert.equal(await evaluate('venueQA.writes.length'), 0);
    const settings = '/studio/account';
    await go(settings, 'designer');
    await until(visible('club-design'));
    assert.ok(!(await evaluate(visible('club-team'))));
    assert.ok(!(await evaluate(visible('club-requests'))));
    await go(settings, 'manager');
    await until(visible('club-profile'));
    assert.ok(!(await evaluate(visible('club-team'))));
    await go(settings, 'ordinary');
    await until(visible(next ? 'studio-profile-company' : 'flow-profile-company'));
    await until('venueQA.requests.includes("/users/me/venues")');
    assert.ok(!(await evaluate(visible('club-design'))));
    await until(visible('studio-clubs'));
    await until(node('studio-clubs') + '.innerText.includes("Register a club")');
    await press('studio-clubs');
    await until(title('Find a club'));
    await press('venue-map');
    await until(visible('venue-name'));
    await until(visible('venue-cancel'));
    await press('venue-cancel');
    await until(visible('event-venue-input'));
    await until(title('Find a club'));
    await evaluate("document.querySelector('[aria-label=Back]').click()");
    await until(visible('studio-clubs'));
    await size(390);
    await go('/users/me', 'personal');
    await until('venueQA.requests.includes("/users/me/venues")');
    await delay(500);
    assert.ok(!(await evaluate(visible('profile-club-access'))));
    assert.ok(!(await evaluate(visible('profile-studio'))));
    assert.ok(!(await evaluate(title('My clubs'))));
    assert.ok(!(await evaluate(title('Manage a club?'))));
    assert.equal(await evaluate('venueQA.summary'), true);
    await shot('personal');
    await go('/clubs', 'personal');
    await until(title('Register a club with your organizer account'));
    assert.ok(!(await evaluate(title('Find a club'))));
    await go('/users/me', 'pending');
    await until(visible('profile-club-access'));
    assert.ok(!(await evaluate(visible('profile-studio'))));
    await press('profile-club-access');
    await until(title('Your applications'));
    assert.ok(!(await evaluate(title('Find a club'))));
    await go('/login', 'anonymous');
    await until('document.body?.innerText.length > 40');
    assert.ok(!(await evaluate(title('Register a club'))));
    await go('/register', 'anonymous');
    await until(title('Organizer account'));
    assert.ok(!(await evaluate(title('Register a club'))));
    await shot('signup');
    if (next) await go('/studio/editor?template=33333333-3333-4333-8333-333333333333', 'owner');
    else {
      await go('/studio/overview', 'owner');
      await press('flow-tab-events');
      await press('flow-create');
      await press('flow-template');
      await press('flow-advance');
      await until(visible('flow-input-name'));
    }
    await delay(500);
    await press(next ? 'studio-editor-next' : 'flow-advance');
    await until(visible('studio-venue'));
    assert.match(await evaluate(node('studio-venue') + '.innerText'), /Old place/);
    await press('event-venue-trigger');
    await until(visible('event-venue-input'));
    await delay(550);
    await press('venue-club-22222222-2222-4222-8222-222222222222');
    await until('!' + visible('event-venue-input'));
    assert.match(await evaluate(node('studio-venue') + '.innerText'), /Atelier Nocturn/);
    assert.ok(await evaluate(visible('event-venue-trigger')));
    await evaluate(node('studio-venue') + '.scrollIntoView({block:"center"})');
    assert.equal(await evaluate('venueQA.summary'), true);
    await shot('creation');
    assert.equal(await evaluate('venueQA.writes.length'), 0);
    assert.deepEqual(
      errors.filter((e) => !/props.pointerEvents|React DevTools|Failed to load resource|favicon/.test(e)),
      [],
    );
    console.log(
      'PASS',
      next ? 'Next' : 'Expo Web',
      'organizer Studio, venue settings, back, roles, pending, template, phone/tablet/desktop',
    );
  },
  { port: process.env.STUDIO_CLUBS_URL || process.env.STUDIO_EXPO_URL ? 0 : 8083 },
).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
