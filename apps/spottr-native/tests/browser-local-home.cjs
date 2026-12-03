// Exercise the feature-enabled Expo web export against the same controlled catalog as Next.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');
const { localHomeFixture, localHomePosters } = require('../../pulse-app/scripts/helpers/localHomeFixture.cjs');

const screenshotDir = path.resolve(__dirname, '../../../.dev/local-home-evidence/expo');
const dist = path.resolve(__dirname, process.env.SPOTTR_WEB_DIST || '../dist');
const poster = fs.readdirSync(path.join(dist, 'assets'), { recursive: true }).find(file => /party-event\..*\.webp$/.test(file)).replaceAll('\\', '/');
function fixture(makeCatalog) {
  const nativeFetch = window.fetch.bind(window), params = new URLSearchParams(location.search);
  const mode = params.get('mode') || 'organic';
  const qa = window.__qa = { requests: [], tracks: [], writes: [], failSave: false, mode };
  const denied = mode === 'unknown' || mode === 'saved';
  if (mode === 'unknown') localStorage.removeItem('spottr.home.city.v1');
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    getCurrentPosition: (success, fail) => denied ? fail({ code: 1 }) : success({ coords: { latitude: 44.4268, longitude: 26.1025, accuracy: 10 } }),
  } });
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: denied ? 'denied' : 'granted' }) } });
  const user = { id: '00000000-0000-4000-8000-000000000100', username: 'Mara', role: mode === 'staff' ? 'organizer' : 'user', preferredLanguage: 'en', hasPassword: true, email: 'home@example.test' };
  if (mode === 'account' || mode === 'staff') localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'home-fixture', user }));
  else localStorage.removeItem('spottr-native.session.v1');
  const { events, premium, standard } = makeCatalog(Date.now(), 'Bucuresti');
  for (const [index, event] of events.entries()) event.bannerUrl = location.origin + '/home-qa/poster-' + index % 6 + '.jpg';
  qa.events = events;
  let genres = JSON.parse(localStorage.getItem('fixture.account.genres') || '["HOUSE","TECHNO","POP","TRANCE"]');
  window.fetch = async (input, options = {}) => {
    const url = new URL(String(input), location.origin), route = url.pathname.split('/api/v1')[1];
    if (!route && url.origin === location.origin) return nativeFetch(input, options);
    if (!route) throw Error('External fetch blocked');
    const city = url.searchParams.get('homeCity'), headers = { 'Content-Type': 'application/json' };
    if (city && qa.mode !== 'unverified') headers['X-Spottr-Home-City'] = city;
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
    qa.requests.push({ route, city, manualCity: url.searchParams.get('city'), page: url.searchParams.get('page'),
      start: url.searchParams.get('startsAfter'), before: url.searchParams.get('startsBefore'), method: options.method });
    const local = qa.mode === 'empty' ? [] : qa.mode === 'small' ? events.slice(2, 4) : events;
    if (route === '/events') {
      const page = Number(url.searchParams.get('page') || 1);
      return reply(city && city !== 'Bucuresti' ? [] : local.slice(20 * (page - 1), 20 * page));
    }
    if (route === '/promotions/active') {
      if (qa.mode === 'failed') return reply({}, 503);
      return reply(qa.mode === 'premium' ? [premium, standard] : qa.mode === 'empty' ? [] : [standard]);
    }
    if (route === '/users/me') return reply(user);
    if (route === '/users/me/home-genres') {
      if (options.method === 'PUT') {
        const body = JSON.parse(options.body); qa.writes.push(body);
        if (qa.failSave) return reply({}, 503);
        genres = body.genres;
        localStorage.setItem('fixture.account.genres', JSON.stringify(genres));
      }
      return reply({ genres });
    }
    if (/^\/promotions\/.+\/track$/.test(route)) { qa.tracks.push(JSON.parse(options.body)); return reply({}); }
    if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
    if (route === '/wardrobe/mine') return reply({ deposits: mode === 'account' ? [{ eventTitle: 'Cluj locker', number: 12 }] : [], staffAccess: mode === 'staff' });
    if (route.endsWith('/social')) return reply({ friends: [], goingCount: 0, interestedCount: 0 });
    const event = events.find(e => route === '/events/' + e.id);
    return reply(event || []);
  };
}

withBrowser(async ({ base, call, evaluate, until, click, errors, delay, onCDPEvent }) => {
  fs.mkdirSync(screenshotDir, { recursive: true });
  const capture = async name => {
    const result = await call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(screenshotDir, name + '.png'), Buffer.from(result.data, 'base64'));
  };
  const photo = base + '/assets/' + poster;
  await call('Page.navigate', { url: photo }); await until('document.readyState === "complete" && location.href === ' + JSON.stringify(photo));
  const posters = await evaluate('(' + localHomePosters.toString() + ')(' + JSON.stringify(photo) + ')');
  await call('Fetch.enable', { patterns: [{ urlPattern: '*/home-qa/poster-*.jpg' }] });
  const unsubscribe = onCDPEvent(message => {
    if (message.method !== 'Fetch.requestPaused') return;
    const index = Number(/poster-(\d+)\.jpg/.exec(message.params.request.url)?.[1]);
    void call('Fetch.fulfillRequest', { requestId: message.params.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'image/jpeg' }], body: posters[index].split(',')[1] });
  });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixture.toString() + ')(' + localHomeFixture.toString() + ');' });
  const el = id => 'document.querySelector(' + JSON.stringify('[data-testid="' + id + '"]') + ')';
  const title = el('promotion-hero') + '?.getAttribute("aria-label")';
  const present = async id => until(el(id));
  const editor = async () => { await click('home-genres-edit'); await present('home-genres-sheet'); await delay(700); };
  const replaceTechno = async () => {
    await click('home-choice-TECHNO'); await until(el('home-choice-JAZZ') + '.getAttribute("aria-disabled") !== "true"');
    await click('home-choice-JAZZ'); await until(el('home-genres-save') + '.getAttribute("aria-disabled") !== "true"');
  };
  const navigate = async mode => { await call('Page.navigate', { url: base + '/?mode=' + mode }); await present('home-search'); };
  const position = async id => { await evaluate(el(id) + '.scrollIntoView({block:"start"})'); await delay(350); };
  const genreIds = () => evaluate('Array.from(document.querySelectorAll(\'[data-testid^="home-genre-"]\'), el => el.dataset.testid.slice("home-genre-".length))');
  await navigate('organic'); await present('home-hero-pause'); await present('home-music');
  await until(el('home-section-upcoming'));
  assert.equal(await evaluate(el('home-city-label') + '.textContent'), 'Bucuresti');
  assert.equal(await evaluate('window.__qa.requests.some(r=>r.route==="/events" && r.city==="Bucuresti" && r.page==="2")'), true);
  assert.equal(await evaluate('new Set(window.__qa.requests.filter(r => r.route === "/events" && r.city).map(r=>r.start)).size'), 1);
  assert.equal(await evaluate('window.__qa.tracks.length'), 0, 'Organic hero and offscreen standard card have no impressions');
  await delay(400); await capture('organic');
  const initial = await evaluate(title);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  await until(title + '!==' + JSON.stringify(initial), 8000);
  await click('home-hero-pause'); const paused = await evaluate(title);
  await click('tab-Explore'); await click('tab-Home'); await present('promotion-hero');
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  await delay(5200); assert.equal(await evaluate(title), paused, 'Manual pause survives refresh on return');
  await click('home-hero-pause'); await position('home-section-upcoming'); const offscreen = await evaluate(title);
  await delay(5200); assert.equal(await evaluate(title), offscreen, 'Offscreen hero does not rotate');
  await click('tab-Home'); await until(el('home-list') + '.scrollTop===0'); const first = await evaluate(title);
  await editor(); await capture('genres-editor');
  await replaceTechno(); await delay(5200);
  assert.equal(await evaluate(title), first, 'Editor pauses rotation');
  await click('home-genres-close'); await until('!' + el('home-genres-sheet'));
  assert.deepEqual(await genreIds(), ['TECHNO', 'HOUSE', 'HIP-HOP', 'DRUM & BASS']);
  await editor(); await replaceTechno(); await click('home-genres-save');
  await until('!' + el('home-genres-sheet')); assert.deepEqual(await genreIds(), ['JAZZ', 'HOUSE', 'HIP-HOP', 'DRUM & BASS']);
  await click('tab-Explore'); await click('event-filters'); await present('discovery-filters-sheet'); await delay(700);
  const choice = async label => evaluate(el('discovery-filters-sheet') + '.querySelector(' + JSON.stringify('[aria-label="' + label + '"]') + ').click()');
  await choice('Tonight'); await click('discovery-city-field'); await choice('Cluj-Napoca'); await click('apply-filters');
  await until('!' + el('discovery-filters-sheet')); await until('window.__qa.requests.some(r=>r.manualCity==="Cluj-Napoca" && r.before)');
  await click('tab-Home'); await present('promotion-hero');
  assert.equal(await evaluate(el('home-city-label') + '.textContent'), 'Bucuresti');
  await click('home-genre-JAZZ'); await present('discover-home-filters');
  assert.match(await evaluate(el('discover-home-filters') + '.textContent'), /Bucuresti.*JAZZ/i);
  await click('tab-Home'); await present('promotion-hero');
  await click('tab-Explore'); await until('!' + el('discover-home-filters'));
  await click('event-filters'); await present('discovery-filters-sheet'); await delay(650);
  assert.match(await evaluate(el('discovery-city-field') + '.textContent'), /Cluj-Napoca/);
  assert.equal(await evaluate(el('discovery-filters-sheet') + '.querySelector(\'[aria-label="Tonight"]\').getAttribute("aria-pressed")'), 'true');
  await click('filters-close'); await until('!' + el('discovery-filters-sheet')); await click('tab-Home'); await present('promotion-hero');
  await position('home-section-nearby'); await capture('nearby-grid');
  await position('home-section-upcoming'); await capture('upcoming-rows');
  await position('home-section-live'); await capture('live-rows');
  await navigate('premium'); await present('promotion-hero');
  assert.equal(await evaluate(title), await evaluate('window.__qa.events[3].title'));
  assert.equal(await evaluate('!!' + el('home-hero-pause')), false);
  await until('window.__qa.tracks.some(t=>t.metric==="impression")'); await capture('premium');
  await click('promotion-hero'); await present('event-content'); await delay(800);
  assert.equal(await evaluate('window.__qa.tracks.filter(t=>t.metric==="click").length'), 1);
  await evaluate('window.__qa.mode="organic"'); await click('sheet-handle'); await until('!' + el('event-content'));
  await present('home-hero-pause'); await capture('detail-return-organic');
  await navigate('small'); await present('promotion-hero'); await capture('small-city');
  await navigate('empty'); await until('document.body.innerText.includes("No upcoming or live events")'); await capture('empty');
  assert.equal(await evaluate('!!' + el('home-section-upcoming')), false);
  await navigate('unknown'); await present('home-city-choose'); await capture('unknown-city');
  assert.equal(await evaluate('window.__qa.requests.some(r=>r.city)'), false);
  await click('home-city-choose'); await present('home-city-sheet');
  await evaluate(el('home-city-sheet') + '.querySelector(\'[aria-label="Bucuresti"]\').click()');
  await until('!' + el('home-city-sheet')); await present('promotion-hero');
  await navigate('saved'); await until(el('home-city-label') + '?.textContent.includes("Saved")');
  await navigate('unverified'); await until('document.body.innerText.includes("Events could not be loaded")');
  assert.equal(await evaluate('!!' + el('promotion-hero')), false, 'Legacy API responses cannot become local organic');
  await navigate('account'); await present('home-music'); assert.deepEqual(await genreIds(), ['HOUSE', 'TECHNO', 'POP', 'TRANCE']);
  await until(el('wardrobe-card') + '?.textContent.includes("Cluj locker")');
  const bookmark = 'event-bookmark-' + await evaluate('window.__qa.events[0].id');
  await click(bookmark); await until('window.__qa.requests.some(r=>r.route.endsWith("/favorite") && r.method==="POST")');
  assert.equal(await evaluate('window.__qa.tracks.filter(t=>t.metric==="click").length'), 0);
  const occurrences = await evaluate('Array.from(document.querySelectorAll(' + JSON.stringify('[data-testid="' + bookmark + '"]') + '), b => b.getAttribute("aria-label"))');
  assert.ok(occurrences.length >= 2 && new Set(occurrences).size === 1);
  await editor(); await replaceTechno();
  await evaluate('window.__qa.failSave=true'); await click('home-genres-save'); await until('document.body.innerText.includes("couldn’t be saved")');
  await evaluate('window.__qa.failSave=false'); await click('home-genres-save'); await until('!' + el('home-genres-sheet'));
  assert.deepEqual(await evaluate('window.__qa.writes.at(-1)'), { genres: ['HOUSE', 'JAZZ', 'POP', 'TRANCE'] });
  await navigate('account'); await present('home-music'); assert.deepEqual(await genreIds(), ['HOUSE', 'JAZZ', 'POP', 'TRANCE']);
  await navigate('staff'); await present('wardrobe-card');
  for (const [width, height] of [[320, 740], [375, 812], [1280, 900]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, mobile: width < 600, deviceScaleFactor: 1 });
    await navigate('organic'); await present('home-music'); await delay(350);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    await capture('organic-' + width);
    if (width === 375) {
      await editor();
      const gap = await evaluate(el('home-genres-save') + '.getBoundingClientRect().top - ' + el('home-choice-JAZZ') + '.getBoundingClientRect().bottom');
      assert.ok(gap >= 12 && gap <= 80, 'Measured editor keeps Save close to the last row: ' + gap);
      await capture('editor-375'); await click('home-genres-close'); await until('!' + el('home-genres-sheet'));
    }
    if (width === 320) {
      await editor();
      await evaluate(`Array.from(${el('home-genres-sheet')}.querySelectorAll('[dir="auto"]')).forEach(node => {
        node.style.fontSize = parseFloat(getComputedStyle(node).fontSize) * 1.6 + 'px'; node.style.lineHeight = '1.2';
      })`);
      await delay(500);
      const bounds = await evaluate(el('home-genres-save') + '.getBoundingClientRect().toJSON()');
      assert.ok(bounds.top >= 0 && bounds.bottom <= height && bounds.left >= 0 && bounds.right <= width);
      await capture('editor-large-type-320');
      await click('home-genres-close'); await until('!' + el('home-genres-sheet'));
    }
  }
  assert.deepEqual(errors, []);
  await call('Fetch.disable'); unsubscribe();
  console.log('PASS local Home pagination, organic/premium and metrics, detail return, preview sections, genre editor, ordered account/guest saves, retry, shortcut, unknown/saved/empty city, legacy API rejection, small and desktop widths');
}, { port: Number(process.env.SPOTTR_TEST_PORT || 8083) }).catch(error => { console.error(error); process.exitCode = 1; });
