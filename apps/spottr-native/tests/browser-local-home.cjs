// Exercise the shipped Expo Home against the same controlled catalog as Next.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');
const { localHomeFixture, localHomePosters, measureHomeRotation } = require('../../pulse-app/scripts/helpers/localHomeFixture.cjs');

const screenshotDir = path.resolve(__dirname, '../../../.dev/home-sliders-evidence/expo');
const dist = path.resolve(__dirname, process.env.SPOTTR_WEB_DIST || '../dist');
const poster = fs.readdirSync(path.join(dist, 'assets'), { recursive: true }).find(file => /party-event\..*\.webp$/.test(file)).replaceAll('\\', '/');
function fixture(makeCatalog) {
  const nativeFetch = window.fetch.bind(window), params = new URLSearchParams(location.search);
  const mode = params.get('mode') || 'organic';
  const qa = window.__qa = { requests: [], tracks: [], writes: [], failSave: false, mode };
  if (mode === 'delayed') qa.promotionGate = new Promise(resolve => { qa.resume = resolve; });
  const denied = mode === 'unknown' || mode === 'saved';
  if (mode === 'unknown') localStorage.removeItem('spottr.home.city.v1');
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    getCurrentPosition: (success, fail) => denied ? fail({ code: 1 }) : success({ coords: { latitude: 44.4268, longitude: 26.1025, accuracy: 10 } }),
  } });
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: denied ? 'denied' : 'granted' }) } });
  const user = { id: '00000000-0000-4000-8000-000000000100', username: 'Mara', role: mode === 'staff' ? 'organizer' : 'user', preferredLanguage: 'en', hasPassword: true, email: 'home@example.test' };
  if (['account', 'staff', 'single'].includes(mode)) localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'home-fixture', user }));
  else localStorage.removeItem('spottr-native.session.v1');
  const { events, premium, standard } = makeCatalog(Date.now(), 'Bucuresti');
  if (mode === 'livePaid') {
    standard.event = events[0];
    events[0].title = 'Subsol Sessions presents a long summer night at the edge of town';
  }
  if (mode === 'expiring') premium.endsAt = new Date(Date.now() + 60_000).toISOString();
  for (const [index, event] of events.entries()) event.bannerUrl = location.origin + '/home-qa/poster-' + index % 6 + '.jpg';
  qa.events = events;
  let music = JSON.parse(localStorage.getItem('fixture.account.genres') || '{"genres":["HOUSE","TECHNO","POP","TRANCE"]}');
  window.fetch = async (input, options = {}) => {
    const url = new URL(String(input), location.origin), route = url.pathname.split('/api/v1')[1];
    if (!route && url.origin === location.origin) return nativeFetch(input, options);
    if (!route) throw Error('External fetch blocked');
    const city = url.searchParams.get('homeCity'), headers = { 'Content-Type': 'application/json' };
    if (city && qa.mode !== 'unverified') headers['X-Spottr-Home-City'] = city;
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers });
    qa.requests.push({ route, city, manualCity: url.searchParams.get('city'), page: url.searchParams.get('page'),
      start: url.searchParams.get('startsAfter'), before: url.searchParams.get('startsBefore'), method: options.method });
    const local = qa.mode === 'empty' ? [] : qa.mode === 'small' ? events.slice(2, 4) :
      qa.mode === 'single' ? [events[4]] : qa.mode === 'livePaid' ? [events[0]] : events;
    if (route === '/events') {
      const page = Number(url.searchParams.get('page') || 1);
      return reply(city && city !== 'Bucuresti' ? [] : local.slice(20 * (page - 1), 20 * page));
    }
    if (route === '/promotions/active') {
      if (qa.promotionGate) {
        qa.heldRefresh = true;
        await qa.promotionGate;
      }
      if (qa.mode === 'failed') return reply({}, 503);
      return reply(['premium', 'expiring'].includes(qa.mode) ? [premium, standard] : qa.mode === 'empty' ? [] : [standard]);
    }
    if (route === '/users/me') return reply(user);
    if (route === '/users/me/home-genres') {
      if (options.method === 'PUT') {
        const body = JSON.parse(options.body); qa.writes.push(body);
        if (qa.failSave) return reply({}, 503);
        if (qa.holdSave) await new Promise(resolve => { qa.releaseSave = resolve; });
        music = body;
        localStorage.setItem('fixture.account.genres', JSON.stringify(music));
      }
      return reply(music);
    }
    if (/^\/promotions\/.+\/track$/.test(route)) { qa.tracks.push({ campaign: route.split('/')[2], ...JSON.parse(options.body) }); return reply({}); }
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
  const pickCity = async city => {
    if (!await evaluate('!!' + el('home-city-sheet'))) await click('home-city-choose');
    await present('home-city-sheet');
    const option = el('home-city-sheet') + '?.querySelector(' + JSON.stringify('[aria-label="' + city + '"]') + ')';
    const point = await evaluate(`(async () => {
      const button = ${option};
      const deadline = performance.now() + 5000;
      let previousTop;
      while (performance.now() < deadline) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const r = button.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (previousTop === r.top && button.contains(document.elementFromPoint(x, y))) return {x, y};
        previousTop = r.top;
      }
      throw Error('City option did not become tappable');
    })()`);
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
    await until('!' + el('home-city-sheet'));
  };
  const editor = async () => { await click('home-genres-edit'); await present('home-genres-sheet'); await delay(700); };
  const replaceTechno = async () => {
    await click('home-choice-TECHNO'); await until(el('home-choice-JAZZ') + '.getAttribute("aria-disabled") !== "true"');
    await click('home-choice-JAZZ'); await until(el('home-genres-save') + '.getAttribute("aria-disabled") !== "true"');
  };
  const navigate = async mode => { await call('Page.navigate', { url: base + '/?mode=' + mode }); await present('home-search'); };
  const position = async id => { await evaluate(el(id) + '.scrollIntoView({block:"start"})'); await delay(350); };
  const genreIds = () => evaluate('Array.from(document.querySelectorAll(\'[data-testid^="home-genre-"]\'), el => el.dataset.testid.slice("home-genre-".length))');
  const exerciseGenreLayouts = async () => {
    const musicHeading = el('home-music') + '.querySelector("[role=heading]").textContent';
    const titleBefore = await evaluate(musicHeading);
    await position('home-music'); await capture('genres-4');
    const geometry = () => evaluate(`(() => {
      const sheet = ${el('home-genres-sheet')};
      const top = sheet.querySelector('[data-testid=sheet-content-viewport]').getBoundingClientRect().top;
      return Array.from(sheet.querySelectorAll('[data-testid^=home-choice-],[data-testid=home-genres-save]'), node => {
        const r = node.getBoundingClientRect();
        return [r.x, r.y - top, r.width, r.height].map(Math.round);
      });
    })()`);
    const saveGenres = async () => {
      await click('home-genres-save');
      await until('!' + el('home-genres-sheet'));
      assert.equal(await evaluate(musicHeading), 'Your genres');
      await position('home-music');
    };
    await editor();
    const fourOptions = await geometry();
    await click('home-choice-TRANCE');
    await present('home-large-genres');
    assert.deepEqual(await geometry(), fourOptions);
    const choiceJazz = el('home-large-JAZZ');
    await evaluate(choiceJazz + '.scrollIntoView({block:"nearest"})');
    await click('home-large-JAZZ');
    await capture('genres-editor-featured');
    await evaluate('window.__qa.failSave=true');
    await click('home-genres-save');
    await until(el('home-genres-sheet') + '.querySelector("[role=alert]")');
    assert.equal(await evaluate(musicHeading), titleBefore);
    const writesBefore = await evaluate('window.__qa.writes.length');
    await evaluate('window.__qa.failSave=false;window.__qa.holdSave=true');
    await evaluate(`(() => {
      const save = ${el('home-genres-save')};
      save.click(); save.click();
    })()`);
    await until('window.__qa.releaseSave');
    assert.equal(await evaluate('window.__qa.writes.length'), writesBefore + 1);
    await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
    assert.ok(await evaluate('!!' + el('home-genres-sheet')));
    assert.equal(await evaluate(musicHeading), titleBefore);
    await evaluate('window.__qa.holdSave=false;window.__qa.releaseSave()');
    await until('!' + el('home-genres-sheet'));
    assert.equal(await evaluate(musicHeading), 'Your genres');
    await position('home-music');
    assert.deepEqual(await genreIds(), ['HOUSE', 'POP', 'JAZZ']);
    const tileBox = id => evaluate(el('home-genre-' + id) + '.getBoundingClientRect().toJSON()');
    const largeBox = await tileBox('JAZZ'), smallBox = await tileBox('HOUSE'), lastBox = await tileBox('POP');
    assert.ok(largeBox.x > smallBox.x && Math.abs(largeBox.top - smallBox.top) < 1 && Math.abs(largeBox.bottom - lastBox.bottom) < 1);
    await capture('genres-3');
    await editor(); await click('home-choice-POP'); await saveGenres();
    assert.deepEqual(await genreIds(), ['HOUSE', 'JAZZ']);
    assert.equal((await tileBox('HOUSE')).height, (await tileBox('JAZZ')).height);
    assert.ok((await tileBox('HOUSE')).height / largeBox.height > .75 && (await tileBox('HOUSE')).height / largeBox.height < .81);
    await capture('genres-2');
    await navigate('account'); await present('home-music'); assert.deepEqual(await genreIds(), ['HOUSE', 'JAZZ']);
    await editor(); await click('home-choice-TRANCE'); await present('home-large-JAZZ');
    assert.equal(await evaluate(choiceJazz + '.getAttribute("aria-checked")'), 'true');
    await click('home-genres-close'); await until('!' + el('home-genres-sheet'));
  };
  if (process.argv.includes('--genres')) {
    await navigate('account');
    await evaluate(`localStorage.setItem('fixture.account.genres', JSON.stringify({genres: ['HOUSE','POP','TRANCE','JAZZ']}))`);
    await navigate('account');
    await present('home-genre-JAZZ');
    await exerciseGenreLayouts();
    assert.deepEqual(errors, []);
    console.log('PASS Expo Web genre layouts, draft, recovery and persistence');
    return;
  }
  await navigate('account');
  const returns = [];
  for (const route of ['search', 'notifications']) {
    await present('promotion-hero-artwork');
    await evaluate(`{
      const card = ${el('promotion-hero')};
      const rect = card.getBoundingClientRect();
      void (window.__qa.beforeReturn = { card, photo: ${el('promotion-hero-artwork')}, width: rect.width, height: rect.height });
    }`);
    await click('home-' + route);
    await present(route === 'search' ? 'search-screen' : 'notifications-back');
    await evaluate(`{
      window.__qa.heldRefresh = false;
      void (window.__qa.promotionGate = new Promise(resolve => { window.__qa.resume = resolve; }));
    }`);
    if (route === 'search') await evaluate(el('search-screen') + '.querySelector(\'[aria-label="Back"]\').click()');
    else await click('notifications-back');
    await until('window.__qa.heldRefresh');
    const snapshot = () => evaluate(`(() => {
      const before = window.__qa.beforeReturn, card = ${el('promotion-hero')}, rect = card?.getBoundingClientRect();
      return { sameCard: card === before.card, samePhoto: ${el('promotion-hero-artwork')} === before.photo,
        loading: !!${el('home-loading-hero')}, width: rect?.width, height: rect?.height,
        stableSize: !!rect && rect.width === before.width && rect.height === before.height && rect.height > 0 };
    })()`);
    const during = await snapshot();
    await evaluate('window.__qa.promotionGate = null; window.__qa.resume()');
    await present('promotion-hero');
    returns.push({ route, during, after: await snapshot() });
  }
  for (const { during, after } of returns) {
    assert.ok(during.sameCard && during.samePhoto && !during.loading && during.stableSize && after.sameCard && after.stableSize,
      'Banner on return: ' + JSON.stringify(returns));
  }
  await navigate('expiring'); await present('promotion-hero');
  assert.equal(await evaluate(title), await evaluate('window.__qa.events[3].title'));
  await click('home-search'); await present('search-screen');
  await evaluate(`{
    const clock = Date.now;
    Date.now = () => clock() + 61_000;
    void (window.__qa.promotionGate = new Promise(resolve => { window.__qa.resume = resolve; }));
  }`);
  await evaluate(el('search-screen') + '.querySelector(\'[aria-label="Back"]\').click()');
  await until('window.__qa.heldRefresh');
  await present('home-loading-hero');
  assert.ok(!await evaluate(el('promotion-hero')), 'A just-expired premium cannot authorize an organic fallback before refresh completes');
  await evaluate('window.__qa.promotionGate = null; window.__qa.resume()');
  await present('promotion-hero');
  await navigate('delayed'); await until('window.__qa.heldRefresh');
  assert.ok(!await evaluate(el('home-section-tonight')), 'First load holds both previews until campaign eligibility is known');
  await evaluate('window.__qa.promotionGate = null; window.__qa.resume()');
  await present('home-section-tonight');
  await navigate('organic'); await present('promotion-hero'); await present('home-music');
  await until(el('home-section-upcoming'));
  assert.deepEqual(await evaluate("Array.from(document.querySelectorAll('[data-testid^=home-carousel-],[data-testid=home-music],[data-testid=home-section-nearby]'), node => node.dataset.testid)"),
    ['home-carousel-tonight', 'home-carousel-upcoming', 'home-music', 'home-section-nearby']);
  const railIds = id => evaluate('Array.from(' + el(id) + '.querySelectorAll("[data-testid^=event-card-]"), node=>node.dataset.testid.slice(11))');
  const contextual = await railIds('home-carousel-tonight');
  assert.equal(new Set(contextual).size, contextual.length);
  assert.ok((await railIds('home-carousel-upcoming')).every(id => !contextual.includes(id)));
  assert.match(await evaluate(el('home-heading') + '.textContent'), /tonight/i);
  assert.doesNotMatch(await evaluate(el('home-heading') + '.textContent'), /Bucuresti|Saved location/i);
  assert.equal(await evaluate('window.__qa.requests.some(r=>r.route==="/events" && r.city==="Bucuresti" && r.page==="2")'), true);
  assert.equal(await evaluate('new Set(window.__qa.requests.filter(r => r.route === "/events" && r.city).map(r=>r.start)).size'), 1);
  assert.equal(await evaluate('window.__qa.tracks.length'), 0, 'Organic hero and offscreen standard card have no impressions');
  await delay(400); await capture('organic');
  const initial = await evaluate(title);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
  const rotation = await evaluate(`(${measureHomeRotation})('[data-testid="promotion-hero"]', '[data-testid="promotion-hero-artwork"]')`);
  assert.ok(rotation.fadeFrames > 0 && rotation.maxCardDelta < 0.1 && rotation.maxArtworkDelta < 0.1, JSON.stringify(rotation));
  await until(title + '!==' + JSON.stringify(initial), 8000);
  assert.equal(await evaluate('!!' + el('home-hero-pause')), false);
  await position('home-section-upcoming'); const offscreen = await evaluate(title);
  await delay(5200); assert.equal(await evaluate(title), offscreen, 'Offscreen hero does not rotate');
  await click('tab-Home'); await until(el('home-list') + '.scrollTop===0'); const first = await evaluate(title);
  await editor(); await capture('genres-editor');
  await replaceTechno(); await delay(5200);
  assert.equal(await evaluate(title), first, 'Editor pauses rotation');
  await click('home-genres-close'); await until('!' + el('home-genres-sheet'));
  assert.deepEqual(await genreIds(), ['TECHNO', 'HOUSE', 'HIP-HOP', 'DRUM & BASS']);
  await editor(); await replaceTechno(); await click('home-genres-save');
  await until('!' + el('home-genres-sheet')); assert.deepEqual(await genreIds(), ['HOUSE', 'HIP-HOP', 'DRUM & BASS', 'JAZZ']);
  await click('tab-Explore'); await click('event-filters'); await present('discovery-filters-sheet'); await delay(700);
  const choice = async label => evaluate(el('discovery-filters-sheet') + '.querySelector(' + JSON.stringify('[aria-label="' + label + '"]') + ').click()');
  await choice('Tonight'); await click('discovery-city-field'); await choice('Cluj-Napoca'); await click('apply-filters');
  await until('!' + el('discovery-filters-sheet')); await until('window.__qa.requests.some(r=>r.manualCity==="Cluj-Napoca" && r.before)');
  await click('tab-Home'); await present('promotion-hero');
  assert.doesNotMatch(await evaluate(el('home-heading') + '.textContent'), /Bucuresti|Cluj-Napoca/i);
  await click('home-genre-JAZZ'); await present('discover-home-filters');
  assert.match(await evaluate(el('discover-home-filters') + '.textContent'), /Bucuresti.*JAZZ/i);
  await click('tab-Home'); await present('promotion-hero');
  await click('tab-Explore'); await until('!' + el('discover-home-filters'));
  await click('event-filters'); await present('discovery-filters-sheet'); await delay(650);
  assert.match(await evaluate(el('discovery-city-field') + '.textContent'), /Cluj-Napoca/);
  assert.equal(await evaluate(el('discovery-filters-sheet') + '.querySelector(\'[aria-label="Tonight"]\').getAttribute("aria-pressed")'), 'true');
  await click('filters-close'); await until('!' + el('discovery-filters-sheet')); await click('tab-Home'); await present('promotion-hero');
  await position('home-section-nearby'); await capture('nearby-grid');
  const nearby = el('home-section-nearby');
  const nearbyPosters = await evaluate(`Array.from(${nearby}.querySelectorAll('[data-testid=browse-poster]'), node => {
    const r = node.getBoundingClientRect();
    return [r.width, r.height, !!node.querySelector('[data-testid=browse-category-badge]'), !!node.querySelector('[data-testid=browse-time-badge]')];
  })`);
  assert.equal(nearbyPosters.length, 4);
  assert.ok(nearbyPosters.every(([width, height, category, date]) => width > 0 && Math.abs(width - height) < 1 && category && date));
  await position('home-section-upcoming'); await capture('upcoming-carousel');
  await position('home-section-tonight'); await capture('tonight-carousel');
  await evaluate(el('home-section-tonight') + '.querySelectorAll("[role=button]")[0].click()');
  await present('discover-home-filters');
  assert.match(await evaluate(el('discover-home-filters') + '.textContent'), /Bucuresti.*Tonight|Tonight.*Bucuresti/i);
  await navigate('premium'); await present('promotion-hero');
  assert.equal(await evaluate(title), await evaluate('window.__qa.events[3].title'));
  assert.equal(await evaluate('!!' + el('home-hero-pause')), false);
  await until('window.__qa.tracks.some(t=>t.metric==="impression")'); await capture('premium');
  await click('home-search'); await present('search-screen');
  await evaluate('void (window.__qa.promotionGate = new Promise(resolve => { window.__qa.resume = resolve; }))');
  await evaluate(el('search-screen') + '.querySelector(\'[aria-label="Back"]\').click()');
  await until('window.__qa.heldRefresh');
  assert.equal(await evaluate(title), await evaluate('window.__qa.events[3].title'), 'A still-active premium survives verification');
  await evaluate('window.__qa.promotionGate = null; window.__qa.resume()');
  await click('promotion-hero'); await present('event-content'); await delay(800);
  assert.equal(await evaluate('window.__qa.tracks.filter(t=>t.metric==="click").length'), 1);
  await evaluate('window.__qa.mode="organic"'); await click('sheet-handle'); await until('!' + el('event-content'));
  await present('promotion-hero'); await capture('detail-return-organic');
  await navigate('small'); await present('promotion-hero'); await capture('small-city');
  assert.equal(await evaluate('!!' + el('home-section-upcoming') + ' || !!' + el('home-section-nearby')), false);
  assert.equal((await railIds('home-carousel-tonight')).length, 2);
  await position('home-carousel-tonight');
  const rail = el('home-carousel-tonight');
  const railPosition = await evaluate(rail + '.getBoundingClientRect().toJSON()');
  await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: railPosition.x + 70, y: railPosition.y + 40, deltaX: 500, deltaY: 0 });
  await until(rail + '.scrollLeft > 0');
  assert.ok(await evaluate(rail + '.scrollWidth - ' + rail + '.clientWidth < 150'), 'Short rail stops at the last real card');
  assert.ok(!await evaluate(el('event-content')), 'Horizontal scrolling does not open the event');
  await navigate('single'); await present('home-single-tonight');
  await present('home-section-nearby');
  assert.equal(await evaluate(nearby + '.querySelectorAll("[data-testid=browse-poster]").length'), 1);
  assert.ok(await evaluate(nearby + '.querySelector("[data-testid=browse-poster]").getBoundingClientRect().width <= ' + nearby + '.clientWidth / 2'));
  assert.equal(await evaluate('!!' + el('home-carousel-tonight')), false);
  assert.ok(await evaluate(el('home-single-tonight') + '.querySelector("[data-testid=event-promoted-badge]") !== null'));
  await position('home-single-tonight'); await capture('single-promoted');
  const singleBounds = await evaluate(el('home-single-tonight') + '.querySelector("[data-testid^=event-card-]").getBoundingClientRect().toJSON()');
  assert.ok(singleBounds.width > 320 && singleBounds.height >= 144 && singleBounds.height < 210, JSON.stringify(singleBounds));
  await until('window.__qa.tracks.some(t=>t.metric==="impression" && t.campaign.endsWith("0002"))');
  const singleId = await evaluate('window.__qa.events[4].id');
  await evaluate(nearby + '.querySelector("[data-testid^=event-bookmark-]").click()');
  await until('window.__qa.requests.some(r=>r.method==="POST" && r.route==="/events/' + singleId + '/favorite")');
  assert.ok(!await evaluate(el('event-content')), 'Saving keeps the reader on Home');
  assert.equal(await evaluate('window.__qa.tracks.filter(t=>t.metric==="click").length'), 0, 'Saving a paid occurrence is not an advertising click');
  await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: singleBounds.x + 50, y: singleBounds.y + 40, deltaX: 500, deltaY: 0 });
  assert.equal(await evaluate(el('event-card-' + singleId) + '.getBoundingClientRect().x'), singleBounds.x, 'A static card cannot scroll sideways');
  await click('event-card-' + singleId); await present('event-content');
  await until('window.__qa.tracks.filter(t=>t.metric==="click" && t.campaign.endsWith("0002")).length===1');
  await navigate('failed'); await present('home-carousel-tonight');
  assert.equal(await evaluate('!!' + el('promotion-hero') + ' || !!' + el('event-promoted-badge')), false);
  await navigate('empty'); await until('document.body.innerText.includes("No upcoming or live events")'); await capture('empty');
  assert.equal(await evaluate('!!' + el('home-section-upcoming')), false);
  await navigate('unknown'); await present('home-city-sheet'); await capture('unknown-city');
  assert.equal(await evaluate('!!' + el('home-location-loading')), true);
  assert.equal(await evaluate('window.__qa.requests.some(r=>r.city)'), false);
  await pickCity('Bucuresti'); await present('promotion-hero');
  await navigate('saved'); await until(el('home-city-choose') + '?.textContent.includes("Saved")');
  assert.doesNotMatch(await evaluate(el('home-heading') + '.textContent'), /Bucuresti|Saved location/i);
  assert.ok(await evaluate('!!(' + el('home-music') + '.compareDocumentPosition(' + el('home-city-choose') + ') & Node.DOCUMENT_POSITION_FOLLOWING)'));
  await pickCity('Cluj-Napoca');
  await until(el('home-city-choose') + '?.textContent.includes("Cluj-Napoca")');
  assert.doesNotMatch(await evaluate(el('home-heading') + '.textContent'), /Cluj-Napoca/i);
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
  assert.deepEqual(await evaluate('window.__qa.writes.at(-1)'), { genres: ['HOUSE', 'POP', 'TRANCE', 'JAZZ'], largeGenreId: null, customized: true });
  await navigate('account'); await present('home-music'); assert.deepEqual(await genreIds(), ['HOUSE', 'POP', 'TRANCE', 'JAZZ']);
  await exerciseGenreLayouts();
  await navigate('staff'); await present('wardrobe-card');
  for (const [width, height] of [[320, 740], [375, 812], [1280, 900]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, mobile: width < 600, deviceScaleFactor: 1 });
    await navigate('organic'); await present('home-music'); await delay(350);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
    await capture('organic-' + width);
    if (width === 375) {
      await editor();
      await evaluate(el('home-choice-JAZZ') + '.scrollIntoView({block:"nearest"})');
      const gap = await evaluate(el('home-genres-save') + '.getBoundingClientRect().top - ' + el('home-choice-JAZZ') + '.getBoundingClientRect().bottom');
      assert.ok(gap >= 0, 'Catalog ends above Save: ' + gap);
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
      await navigate('livePaid'); await present('home-single-live');
      const card = el('home-single-live') + '.querySelector("[data-testid^=event-card-]")';
      await evaluate(`Array.from(${card}.querySelectorAll('[dir="auto"]')).forEach(node => {
        node.style.fontSize = parseFloat(getComputedStyle(node).fontSize) * 1.6 + 'px'; node.style.lineHeight = '1.2';
      })`);
      await position('home-single-live');
      assert.ok(await evaluate(`(() => {
        const c = ${card}, title = Array.from(c.querySelectorAll('[dir="auto"]')).find(el=>el.textContent === window.__qa.events[0].title);
        const control = c.querySelector('[data-testid^=event-bookmark-]').getBoundingClientRect();
        return c.scrollWidth <= c.clientWidth && title.scrollHeight <= title.clientHeight + 1 &&
          control.width >= 44 && control.height >= 44 && c.querySelector('[data-testid=event-live-badge]') && !!c.querySelector('[data-testid=event-promoted-badge]');
      })()`));
      await capture('single-promoted-live-large-type-320');
    }
    if (width === 1280) {
      await navigate('small'); await present('home-carousel-tonight');
      assert.ok(await evaluate(rail + '.scrollWidth <= ' + rail + '.clientWidth + 1'), 'Two cards fit wide layouts without horizontal overflow');
    }
  }
  assert.deepEqual(errors, []);
  await call('Fetch.disable'); unsubscribe();
  console.log('PASS local Home pagination, organic/premium and metrics, detail return, preview sections, genre editor, ordered account/guest saves, retry, shortcut, unknown/saved/empty city, legacy API rejection, small and desktop widths');
}, { port: Number(process.env.SPOTTR_TEST_PORT || 8083) }).catch(error => { console.error(error); process.exitCode = 1; });
