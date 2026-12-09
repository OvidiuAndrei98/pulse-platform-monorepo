// Local, synthetic Home location scenarios shared by Next and Expo Web.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');
const { localHomeFixture } = require('../../pulse-app/scripts/helpers/localHomeFixture.cjs');

const web = process.env.HOME_CITY_PLATFORM === 'web';
const preview = process.env.NAVIGATION_TEST_URL || 'http://127.0.0.1:8084';
if (!['localhost', '127.0.0.1'].includes(new URL(preview).hostname)) throw Error('Local preview required');

function fixture(makeCatalog, web) {
  const mode = new URLSearchParams(location.search).get('locationCase') || 'denied';
  const key = web ? 'spottr:home-city' : 'spottr.home.city.v1';
  localStorage.removeItem('pulse_token');
  localStorage.removeItem('spottr-native.session.v1');
  localStorage.setItem('i18nextLng', 'en');
  sessionStorage.removeItem('spottr:home-location-requested');
  if (mode === 'saved') localStorage.setItem(key, 'Cluj-Napoca');
  else if (sessionStorage.getItem('qa-home-city-preserve') !== '1') localStorage.removeItem(key);
  sessionStorage.removeItem('qa-home-city-preserve');
  if (mode === 'skipped') sessionStorage.setItem('spottr:home-location-requested', '1');
  const qa = window.__cityQA = { requests: [], holdNext: false };
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: {
    query: async () => ({ state: mode === 'denied' || mode === 'saved' ? 'denied' : mode === 'skipped' ? 'prompt' : 'granted' }),
  } });
  const position = (latitude = 44.4268, longitude = 26.1025, accuracy = 10) => ({ coords: { latitude, longitude, accuracy } });
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: {
    getCurrentPosition(success, failure) {
      if (qa.holdNext || mode === 'pending') {
        qa.releaseFix = () => success(position());
        return;
      }
      if (mode === 'unavailable') return failure({ code: 2 });
      if (mode === 'unresolved') return success(position(40.7128, -74.006));
      if (mode === 'automatic') return success(position());
      if (mode === 'denied' || mode === 'skipped') return failure({ code: 1 });
      success(position(44.4268, 26.1025, 8000));
    },
  } });
  const { events } = makeCatalog(Date.now());
  const original = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (!url.pathname.includes('/api/v1/')) return original(input, options);
    const route = url.pathname.split('/api/v1')[1], city = url.searchParams.get('homeCity');
    qa.requests.push({ route, city });
    const headers = { 'content-type': 'application/json' };
    if (city) headers['X-Spottr-Home-City'] = city;
    const reply = (value, status = 200) => new Response(JSON.stringify(value), { status, headers });
    if (route === '/events') return reply(city === 'Bucuresti' && Number(url.searchParams.get('page') || 1) === 1 ? events.slice(0, 3) : []);
    if (route === '/promotions/active') return reply([]);
    if (route === '/event-feed') return reply({ items: [] });
    if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
    if (route === '/wardrobe/mine') return reply({ deposits: [], staffAccess: false });
    if (route.endsWith('/social')) return reply({ friends: [], goingCount: 0, interestedCount: 0 });
    if (route === '/users/me') return reply({}, 401);
    return reply([]);
  };
}

withBrowser(async ({ base, call, evaluate, until, click, capture, delay, errors }) => {
  const origin = web ? preview : base;
  const modal = web ? 'home-city-dialog' : 'home-city-sheet';
  const selector = id => `[data-testid="${id}"]`;
  const element = id => `document.querySelector(${JSON.stringify(selector(id))})`;
  const storage = web ? 'spottr:home-city' : 'spottr.home.city.v1';
  const city = () => evaluate(`localStorage.getItem(${JSON.stringify(storage)})`);
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `(${fixture.toString()})(${localHomeFixture.toString()},${JSON.stringify(web)});`,
  });
  const open = async mode => {
    await call('Page.navigate', { url: origin + '/?locationCase=' + mode });
    await until('window.__cityQA');
  };
  const choose = async value => {
    if (web) {
      await click('home-city');
      const option = `[role="option"][data-value="${value}"]`;
      await until(`document.querySelector(${JSON.stringify(option)})`);
      await evaluate(`document.querySelector(${JSON.stringify(option)}).click()`);
    } else {
      await evaluate(`${element(modal)}.querySelector('[aria-label="${value}"]').click()`);
    }
    await until('!' + element(modal));
    await until(`localStorage.getItem(${JSON.stringify(storage)})===${JSON.stringify(value)}`);
  };
  const close = async kind => {
    if (kind === 'back') await evaluate('history.back()');
    else if (kind === 'escape') {
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
    } else if (kind === 'backdrop') {
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: 8, y: 120, button: 'left', clickCount: 1 });
      await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 8, y: 120, button: 'left', clickCount: 1 });
    } else if (kind === 'handle') await click('sheet-handle');
    else if (web) await evaluate(`${element(modal)}.querySelector('button[aria-label="Close"]').click()`);
    else await click('home-city-close');
    await until('!' + element(modal));
    await until('!' + element('home-location-loading'));
    assert.equal(await city(), 'Bucuresti');
    await delay(350);
    assert.equal(await evaluate('!!' + element(modal)), false, 'Dismissed picker must not reopen');
  };
  const initialFailure = async mode => {
    await open(mode);
    await until(element(modal));
    await delay(web ? 150 : 600);
    assert.equal(await evaluate('!!' + element('home-location-loading')), true);
    assert.equal(await evaluate(`!!document.querySelector('${web ? '[data-home-section=music]' : '[data-testid=home-music]'}')`), false);
    assert.equal(await evaluate('window.__cityQA.requests.some(r=>r.city)'), false, 'No market request before choosing a city');
    if (web) {
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab' });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab' });
      assert.equal(await evaluate(`${element(modal)}.contains(document.activeElement)`), true, 'Keyboard focus stays in the modal');
    }
  };

  for (const mode of ['denied', 'imprecise', 'unavailable', 'unresolved', ...(web ? ['skipped'] : [])]) {
    await initialFailure(mode);
    await close('x');
  }
  for (const kind of ['escape', 'backdrop', ...(web ? ['back'] : ['handle'])]) {
    await initialFailure('imprecise');
    await close(kind);
  }
  await initialFailure('imprecise');
  await evaluate('window.__cityQA.holdNext=true');
  await click('home-city-retry');
  await until('window.__cityQA.releaseFix');
  await choose('Cluj-Napoca');
  await evaluate('window.__cityQA.releaseFix()');
  await delay(350);
  assert.equal(await city(), 'Cluj-Napoca', 'Late GPS response must not overwrite manual choice');
  assert.equal(await evaluate('window.__cityQA.requests.some(r=>r.city && r.city!=="Cluj-Napoca")'), false);
  await evaluate("sessionStorage.setItem('qa-home-city-preserve','1')");
  await call('Page.reload');
  await until(`document.querySelector('${web ? '[data-testid=home-saved-city]' : '[data-testid=home-city-choose]'}')`);
  assert.equal(await city(), 'Cluj-Napoca');
  assert.equal(await evaluate('!!' + element(modal)), false, 'Reload must keep the saved choice without reopening the picker');
  await open('saved');
  await until(`document.querySelector('${web ? '[data-testid=home-saved-city]' : '[data-testid=home-city-choose]'}')`);
  assert.equal(await evaluate('!!' + element(modal)), false);
  if (web) {
    await until("document.querySelector('[data-home-genre]')");
    await delay(350);
  }
  await click(web ? 'home-saved-city' : 'home-city-choose');
  await until(element(modal));
  await delay(web ? 100 : 600);
  if (web) await evaluate(`${element(modal)}.querySelector('button[aria-label="Close"]').click()`);
  else await click('home-city-close');
  await until('!' + element(modal));
  assert.equal(await city(), 'Cluj-Napoca', 'Canceling an edit must retain the saved city');

  await open('automatic');
  await until(`localStorage.getItem(${JSON.stringify(storage)})==='Bucuresti'`);
  assert.equal(await evaluate('!!' + element(modal)), false);
  await open('pending');
  await until('window.__cityQA.releaseFix && ' + element('home-location-loading'));
  assert.equal(await evaluate('!!' + element(modal)), false, 'Do not show the picker before location lookup settles');
  await evaluate('window.__cityQA.releaseFix()');
  await until('!' + element('home-location-loading'));
  assert.equal(await evaluate('!!' + element(modal)), false);

  for (const width of [320, 390, 1280]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: width < 768 });
    await initialFailure('imprecise');
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth+1'), false);
    const buttons = await evaluate(`${element(modal)}.querySelectorAll('button,[role=button]').length`);
    assert.ok(buttons >= 2);
    await capture(`home-city-${web ? 'web' : 'native'}-${width}`);
    await choose('Cluj-Napoca');
  }
  assert.deepEqual(errors.filter(e => !e.includes('Failed to load resource')), []);
  console.log('PASS Home city: skeleton, all lookup failures, X/Escape/backdrop/handle fallback, selection, saved cancel, late GPS, success and widths320/390/1280 (' + (web ? 'Web' : 'Native-web') + ')');
}).catch(error => { console.error(error); process.exitCode = 1; });
