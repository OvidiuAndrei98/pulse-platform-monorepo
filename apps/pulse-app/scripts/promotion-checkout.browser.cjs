const assert = require('node:assert/strict');
const { withBrowser } = require('../../spottr-native/tests/browser-harness.cjs');

const base = process.env.PROMOTION_TEST_URL || 'http://127.0.0.1:8085';
if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw Error('LOCAL_TEST_SERVER_REQUIRED');
const campaign = '00000000-0000-4000-8000-000000000050';

withBrowser(async ({ call, evaluate, until, delay }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${function mock(campaign) {
    const original = window.fetch.bind(window);
    const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
    localStorage.setItem('pulse_token', 'promotion-qa');
    localStorage.setItem('i18nextLng', 'en');
    const qa = window.__qa = { keys: [], attempts: [], status: 'pending_payment' };
    const user = { id: id(1), username: 'Promotion QA', email: 'organizer@example.test', role: 'organizer', preferredLanguage: 'en' };
    const event = { id: id(10), organizerId: user.id, title: 'Promotion QA night', status: 'published', city: 'Cluj', category: 'TECHNO', locationName: 'Venue', startTime: '2035-01-01T18:00:00Z', endTime: '2035-01-02T06:00:00Z', ticketTypes: [], lineup: [] };
    const billing = { type: 'company', name: 'Fixture Club', taxId: 'RO123456', registrationNumber: '', address: 'Test street 1', city: 'Cluj', county: 'Cluj', sector: '', country: 'Romania' };
    window.fetch = async (input, options = {}) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
      const route = url.pathname.split('/api/v1')[1];
      if (!route) {
        if (url.origin === location.origin) return original(input, options);
        throw new Error('External request blocked');
      }
      const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      if (route === '/users/me') return reply(user);
      if (route === '/users/me/billing-details') return reply({ details: billing });
      if (route.includes('/organizer/profile/')) return reply({ userId: user.id, cui: billing.taxId, companyName: billing.name, fiscalAddress: billing.address, verificationStatus: 'approved', isVerified: true });
      if (route === '/dashboard/events') return reply([event]);
      if (route === '/events') return reply([event]);
      if (route === '/promotions/active') return reply([
        { campaignId: id(51), placement: 'feed', endsAt: '2035-01-02T00:00:00Z', event: { ...event, id: id(11), title: 'Promoted live QA', startTime: '2020-01-01T00:00:00Z' } },
        { campaignId: id(52), placement: 'home_banner', endsAt: '2020-01-02T00:00:00Z', event: { ...event, id: id(12), title: 'Expired banner QA' } },
      ]);
      if (route.endsWith('/social')) return reply({ friends: [], goingCount: 0, interestedCount: 0 });
      if (route === '/dashboard/promotions/plans') return reply([{ id: 'one_day', placement: 'home_banner', name: 'One day', description: '', days: 1, amountRon: 50 }]);
      if (route === '/dashboard/promotions/availability') return reply({ capacity: 5, availableSlots: 5 });
      if (route === '/dashboard/promotions') return reply([{ id: campaign, eventId: event.id, eventTitle: event.title, plan: 'one_day', placement: 'home_banner', startsAt: '2035-01-01T00:00:00Z', endsAt: '2035-01-02T00:00:00Z', status: qa.status, amountRon: 50, impressionsCount: 0, clicksCount: 0, ctr: 0 }]);
      if (route.endsWith('/reconcile')) {
        qa.attempts.push(route);
        if (!route.includes(campaign)) return reply({ error: 'Not found' }, 404);
        return reply({ campaignId: campaign, status: qa.status, ...(qa.status === 'pending_payment' ? { checkoutUrl: 'https://checkout.stripe.com/c/test' } : {}) });
      }
      if (route === '/dashboard/promotions/checkout') {
        qa.keys.push(new Headers(options.headers).get('Idempotency-Key'));
        await new Promise(resolve => setTimeout(resolve, 250));
        return reply({ title: 'Temporarily unavailable', detail: 'Temporarily unavailable' }, 503);
      }
      return reply([]);
    };
  }.toString()})(${JSON.stringify(campaign)});` });
  const contents = (copy) => `document.body?.textContent.toLowerCase().includes(${JSON.stringify(copy.toLowerCase())})`;
  const button = (label) => `Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(label)} && !b.disabled)`;
  const navigate = async (search) => {
    await call('Page.navigate', { url: `${base}/dashboard/promotions${search}` });
    await until(contents('Statistics by event'), 60000);
  };
  await navigate('?payment=success');
  await until(`!location.search.includes('payment=')`);
  assert.equal(await evaluate('window.__qa.attempts.length'), 0);
  assert.equal(await evaluate(contents('Payment received.')), false);

  await navigate(`?payment=success&campaignId=${campaign}`);
  await until(button('Continue payment'));
  assert.equal(await evaluate('window.__qa.attempts.length'), 1);
  assert.equal(await evaluate(contents('Payment received.')), false);
  await evaluate(`window.__qa.status = 'scheduled'; ${button('Check payment')}.click();`);
  await until(contents('Payment received.'));
  await until(`Array.from(document.querySelectorAll('article')).some(el=>el.textContent.includes('Scheduled'))`);
  assert.equal(await evaluate('window.__qa.keys.length'), 0);

  await until(button('Pay and promote'));
  await evaluate(`{ const b = ${button('Pay and promote')}; b.click(); b.click(); }`);
  await until(`window.__qa.keys.length === 1 && Boolean(${button('Pay and promote')})`);
  await evaluate(`${button('Pay and promote')}.click()`);
  await until(`window.__qa.keys.length === 2 && Boolean(${button('Pay and promote')})`);
  const keys = await evaluate('window.__qa.keys');
  assert.match(keys[0], /^[a-f0-9-]{36}$/);
  assert.equal(keys[0], keys[1]);

  await navigate('?payment=success&campaignId=00000000-0000-4000-8000-000000000099');
  await until(contents("We couldn't verify the payment."));
  await delay(200);
  assert.equal(await evaluate(contents('Payment received.')), false);
  await call('Page.navigate', { url: base + '/' });
  await until(contents('Promoted live QA'), 60000);
  assert.equal(await evaluate(contents('Expired banner QA')), false);
  console.log('PASS Next promotion return verification, pending-session recovery, double-click guard, retry key, foreign campaign failure and active delivery');
}).catch(error => { console.error(error); process.exitCode = 1; });
