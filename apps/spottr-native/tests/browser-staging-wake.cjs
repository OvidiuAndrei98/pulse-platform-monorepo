// Run against an Expo Web export with the fixture IDs documented in infra/staging/README.md.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');

function fixture() {
  const local = window.fetch.bind(window);
  const qa = (window.__qa = { starts: 0, health: 0, catalog: 0, codes: 0, leaks: 0, ready: false });
  const existing = new URLSearchParams(location.search).has('existing');
  qa.visibility = (value) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value });
    document.dispatchEvent(new Event('visibilitychange'));
  };
  const user = {
    id: '00000000-0000-4000-9000-000000000001',
    username: 'QA',
    email: 'qa@example.test',
    role: 'user',
    hasPassword: true,
  };
  localStorage.clear();
  if (existing) localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'personal', user }));
  localStorage.setItem('spottr.home.city.v1', 'Bucuresti');
  localStorage.setItem(
    'spottr-native:preferences:v1',
    JSON.stringify({ language: existing ? 'ro' : 'en', saved: [] }),
  );
  Object.defineProperty(navigator, 'permissions', {
    value: { query: async () => ({ state: 'denied' }) },
    configurable: true,
  });
  window.fetch = async (input, options = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const headers = new Headers(options.headers);
    const auth = headers.get('authorization');
    const reply = (data, status = 200) =>
      Response.json(data, { status, headers: { 'X-Spottr-Home-City': 'Bucuresti' } });
    if (url.hostname === 'cognito-idp.eu-central-1.amazonaws.com') {
      if (auth) qa.leaks++;
      const body = JSON.parse(options.body);
      if (body.ClientId !== 'testclientid12345678') throw Error('Use fixture configuration only');
      if (body.AuthFlow === 'USER_AUTH') {
        qa.codes++;
        return reply({ ChallengeName: 'EMAIL_OTP', Session: 'fixture-challenge' });
      }
      if (body.ChallengeResponses.EMAIL_OTP_CODE !== '12345678')
        return reply({ __type: 'CodeMismatchException' }, 400);
      return reply({ AuthenticationResult: { AccessToken: 'operator-token' } });
    }
    if (url.hostname.endsWith('.execute-api.eu-central-1.amazonaws.com')) {
      if (
        url.hostname !== 'abc123test.execute-api.eu-central-1.amazonaws.com' ||
        url.pathname !== '/start' ||
        options.method !== 'POST' ||
        auth !== 'Bearer operator-token'
      )
        throw Error('Unexpected control request');
      qa.starts++;
      return reply({ status: 'starting' }, 202);
    }
    if (auth === 'Bearer operator-token') qa.leaks++;
    if (url.origin === location.origin && !url.pathname.startsWith('/api/')) return local(input, options);
    if (url.pathname === '/health') {
      if (auth) qa.leaks++;
      qa.health++;
      return reply({ status: qa.ready ? 'healthy' : 'unhealthy' }, qa.ready ? 200 : 503);
    }
    if (!url.pathname.includes('/api/v1/')) throw Error('Unexpected external request');
    const route = url.pathname.split('/api/v1')[1];
    if (route === '/events') qa.catalog++;
    if (!qa.ready) return reply({}, 503);
    if (route === '/users/me') {
      qa.restored = auth === 'Bearer personal';
      return reply(user);
    }
    if (route === '/notifications') return reply({ items: [], unreadCount: 0 });
    if (route === '/wardrobe/mine') return reply({ deposits: [], staffAccess: false });
    if (route === '/event-feed') return reply({ items: [] });
    return reply([]);
  };
}

withBrowser(async ({ base, call, click, input, evaluate, until, delay, capture, errors }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixture.toString() + ')()' });
  const el = (id) => 'document.querySelector("[data-testid=' + id + ']")';
  for (const width of [390, 320]) {
    const existing = width === 390;
    await call('Emulation.setDeviceMetricsOverride', {
      width,
      height: existing ? 844 : 568,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await call('Page.navigate', { url: base + (existing ? '/?existing=1' : '/') });
    await until(el('staging-open'));
    await capture('wake-home-' + width);
    await click('staging-open');
    await until(el('staging-email'));
    await delay(600);
    await click('staging-close');
    await until('!' + el('staging-sheet'));
    assert.equal(await evaluate('__qa.codes + __qa.starts'), 0);
    await click('staging-open');
    await delay(600);
    await input('staging-email', 'operator@example.test');
    await click('staging-submit');
    await until(el('staging-code'));
    // Simulate leaving for Mail. The normal Home verification on return
    // must not discard the open challenge or send a second code.
    await evaluate('__qa.visibility("hidden")');
    await delay(150);
    await evaluate('__qa.visibility("visible")');
    await delay(450);
    await input('staging-code', '000000');
    await click('staging-submit');
    await until('document.querySelector("[role=alert]")');
    await delay(400);
    assert.equal(await evaluate('__qa.starts'), 0);
    await capture('wake-code-' + width);
    await input('staging-code', '12345678');
    await click('staging-submit');
    await until(el('staging-wait') + ' && __qa.health===1');
    await delay(700);
    await capture('wake-wait-' + width);
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false);
    if (existing) {
      await evaluate('__qa.visibility("hidden")');
      await delay(5400);
      assert.equal(await evaluate('__qa.health'), 1, 'Health polling paused in background');
    }
    await evaluate('__qa.before = __qa.catalog; __qa.ready = true');
    if (existing) await evaluate('__qa.visibility("visible")');
    await until('!' + el('staging-sheet') + ' && !' + el('staging-open') + ' && __qa.catalog > __qa.before');
    if (existing) await until('__qa.restored');
    assert.deepEqual(await evaluate('[__qa.codes,__qa.starts,__qa.leaks]'), [1, 1, 0]);
    assert.equal(await evaluate('JSON.stringify(localStorage).includes("operator-token")'), false);
    await capture('wake-ready-' + width);
  }
  assert.deepEqual(errors, []);
  console.log(
    'Staging wake passed on 390x844 and 320x568. Offline session and guest, cancel, wrong code, wait, Home recovery.',
  );
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
