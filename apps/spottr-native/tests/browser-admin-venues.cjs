// Run against an Expo web export or ADMIN_TEST_URL pointing at local Next.js.
const assert = require('node:assert/strict');
const { withBrowser } = require('./browser-harness.cjs');

function fixture() {
  const local = window.fetch.bind(window);
  const admin = {
    id: '11111111-1111-4111-8111-111111111111',
    username: 'reviewer',
    role: 'admin',
    preferredLanguage: 'en',
    email: 'reviewer@example.invalid',
    hasPassword: true,
    createdAt: '2026-01-01T00:00:00Z',
  };
  const proposal = {
    name: 'Nova QA',
    city: 'București',
    address: 'Strada Test 7',
    latitude: 44.43,
    longitude: 26.09,
    category: 'Club',
  };
  const claim = {
    id: '22222222-2222-4222-8222-222222222222',
    applicant: 'ana',
    kind: 'new',
    relation: 'Owner',
    contact: 'contact@example.invalid',
    channel: 'nova.example.invalid',
    status: 'pending',
    history: [],
    revision: 3,
    proposal,
    createdAt: '2026-12-30T14:00:00Z',
  };
  const allowed = !location.search.includes('limited');
  localStorage.setItem('pulse_token', 'qa-admin');
  localStorage.setItem('spottr-native.session.v1', JSON.stringify({ token: 'qa-admin', user: admin }));
  localStorage.setItem('i18nextLng', 'en');
  const qa = (window.venueQA = { reads: [], writes: [], fail: false, mine: 0 });
  window.fetch = async (input, options = {}) => {
    const url = new URL(input.url || input, location.origin);
    const path = url.pathname.split('/api/v1')[1];
    if (!path && url.origin === location.origin) return local(input, options);
    const reply = (data, status = 200) =>
      new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    if (path === '/users/me' || path === '/auth/me') return reply(admin);
    if (path === '/admin/access')
      return reply({
        state: 'verified',
        environment: 'test',
        permissions: ['overview', 'verifications', ...(allowed ? ['venueVerifications', 'edit'] : [])],
        role: allowed ? 'owner' : 'support',
        stagingSession: true,
        expires: new Date(Date.now() + 900000).toISOString(),
      });
    if (path === '/users/me/venues') {
      qa.mine++;
      return reply({ code: 'VENUE_UNAVAILABLE' }, 503);
    }
    if (path === '/admin/venues/cases') {
      return reply({items: qa.writes.some(item=>item.action==='confirm_location') ? [] : [{
        id:'33333333-3333-4333-8333-333333333333',venueId:'44444444-4444-4444-8444-444444444444',
        openedAt:claim.createdAt,venueName:proposal.name,revision:7,canConfirm:true,urgent:true,tickets:12,
        reason:'Incorrect venue',appealReason:'Booking verified',
        event:{title:'Night QA',startTime:'2027-01-02T18:00:00Z',organizer:'dan'},
        history:[{at:claim.createdAt,action:'appeal',reason:'Evidence received'}],
      }]});
    }
    if (path === '/admin/venues') {
      if (options.method === 'POST') {
        const body = JSON.parse(options.body);
        qa.writes.push(body);
        claim.status = 'approved';
        claim.revision++;
        return reply({ id: claim.id, status: claim.status, revision: claim.revision });
      }
      const state = url.searchParams.get('status');
      qa.reads.push(state);
      if (qa.fail) return reply({ code: 'VENUE_UNAVAILABLE' }, 503);
      return reply({ items: !state || state === claim.status ? [claim] : [] });
    }
    return reply({ items: [], rows: [], notifications: [], unreadCount: 0 });
  };
}
withBrowser(
  async ({ base, call, evaluate, until, errors, capture }) => {
    const next = !!process.env.ADMIN_TEST_URL,
      origin = process.env.ADMIN_TEST_URL || base;
    assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
    await call('Page.addScriptToEvaluateOnNewDocument', { source: '(' + fixture.toString() + ')()' });
    const open = (section, limited = false) =>
      call('Page.navigate', {
        url:
          origin +
          (next ? '/admin/' + section + '?' : '/admin?section=' + section + '&') +
          (limited ? 'limited=1' : ''),
      });
    const visible = (s) => 'document.body?.innerText.includes(' + JSON.stringify(s) + ')';
    const press = async (text, screenshot) => {
      const button =
        'Array.from(document.querySelectorAll(\'button,a,[role="button"],[role="tab"]\')).find(b=>b.getBoundingClientRect().width && b.textContent.includes(' +
        JSON.stringify(text) +
        '))';
      await until(button);
      await evaluate(button + '.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"})');
      const { x, y, reachable } = await evaluate(`(() => {
        const el = ${button}, rect = el.getBoundingClientRect();
        const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
        return {x, y, reachable: el.contains(document.elementFromPoint(x,y))};
      })()`);
      assert.ok(reachable, text + ' must be reachable after scrolling');
      if (screenshot) await capture(screenshot);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
    };
    const size = (width) =>
      call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 840,
        deviceScaleFactor: 1,
        mobile: width < 600,
      });
    await size(390);
    await open('more');
    await until(visible('Verifications'));
    await press('Club reviews');
    await until(visible('Nova QA'));
    assert.equal(await evaluate('venueQA.mine'), 0);
    assert.equal(await evaluate('venueQA.reads.at(-1)'), 'pending');
    await capture('admin-venues-' + (next ? 'web' : 'native') + '-queue');
    await press('Nova QA');
    await until(visible('contact@example.invalid'));
    await press('Approve', 'admin-venues-' + (next ? 'web' : 'native') + '-review');
    assert.equal(await evaluate('venueQA.writes.length'), 0);
    await press('Confirm');
    await until('venueQA.writes.length===1 && ' + visible('No pending requests'));
    const [body] = await evaluate('venueQA.writes');
    assert.equal(body.action, 'approve');
    assert.equal(body.revision, 3);
    assert.ok(body.reason.trim() && body.idempotencyKey);
    await size(1340);
    await press('Approved');
    await until(visible('Nova QA'));
    await capture('admin-venues-' + (next ? 'web' : 'native') + '-desktop');
    await evaluate('venueQA.fail=true');
    await press('Pending');
    await until(visible('Try again'));
    await evaluate('venueQA.fail=false');
    await press('Try again');
    await until(visible('No pending requests'));
    assert.equal(await evaluate('venueQA.writes.length'), 1);
    await press('Location disputes');
    await until(visible('Night QA'));
    await size(390);
    await press('Night QA');
    await until(visible('Booking verified'));
    await press('Confirm location');
    await until(visible('Enter a reason'));
    const reasonInput = `[...document.querySelectorAll('input,textarea')].find(el=>el.getBoundingClientRect().width && (el.getAttribute('aria-label')==='Reason for organizer' || el.closest('label')?.textContent.includes('Reason for organizer')))`;
    await until(reasonInput);
    await evaluate(`(() => {const el=${reasonInput}; el.scrollIntoView({block:'center'});el.focus();})()`);
    await call('Input.insertText',{text:'Verified by owner'});
    await until(reasonInput + '.value==="Verified by owner"');
    await press('Confirm location','admin-venues-'+(next?'web':'native')+'-case');
    await until(visible('Verified by owner'));
    await press('Confirm');
    await until(visible('No open disputes'));
    const decision=await evaluate('venueQA.writes.at(-1)');
    assert.equal(decision.action,'confirm_location');
    assert.equal(decision.revision,7);
    assert.equal(decision.reason,'Verified by owner');
    await open('venues', true);
    await until(visible('This section is restricted'));
    assert.deepEqual(await evaluate('venueQA.reads'), []);
    assert.deepEqual(
      errors.filter((e) => !/props.pointerEvents|React DevTools|Failed to load resource|favicon/.test(e)),
      [],
    );
    console.log(
      'PASS',
      next ? 'Next' : 'Expo web',
      'admin menu, queue, decision, history, retry, edition dispute, restricted role',
    );
  },
  { port: Number(process.env.ADMIN_TEST_PORT || 8083) },
).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
