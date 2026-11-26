const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');

const source = fs.readFileSync(path.join(__dirname, '../../pulse-app/scripts/groups.browser.cjs'), 'utf8');
const start = source.indexOf('function(){');
const end = source.indexOf('}.toString()})()`', start);
assert.ok(start >= 0 && end > start);
const fixture = source.slice(start, end + 1);
const id = value => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
const route = '/groups/' + id(20) + '/outings/' + id(30);
const node = testID => `document.querySelector('[data-testid="${testID}"]')`;

withBrowser(async ({ call, evaluate, until, click }) => {
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    (${fixture})();
    localStorage.setItem('spottr-native.session.v1', JSON.stringify({
      version: 1, token: 'isolated-outing-layout',
      user: { id: '${id(1)}', username: 'Franco QA', email: 'group1@example.invalid',
        role: 'user', hasPassword: true, preferredLanguage: 'en', createdAt: '2026-01-01T00:00:00Z' }
    }));
    const qa = window.__permanentGroups;
    qa.group.outings[0].options[0].ticketAvailability = 'on_sale';
    qa.events[1].title = 'A long alternative event title to exercise wrapping on smaller screens';
  ` });

  for (const width of [320, 390]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true });
    await call('Page.navigate', { url: 'http://localhost:8083' + route + '?case=has-owned' });
    await until(node('group-propose-alternative'), 60000);
    assert.equal(await evaluate(`!!${node('group-toggle-alternatives')}`), false);
    await click('group-propose-alternative');
    await until(node('group-send-event-' + id(11)), 15000);
    await click('group-send-event-' + id(11));
    await until(`location.pathname === '${route}' && ${node('group-toggle-alternatives')}`, 15000);
    assert.equal(await evaluate(`window.__permanentGroups.writes.filter(w => w.route.endsWith('/proposals')).length`), 1);
    await click('group-toggle-alternatives');
    await until(node('group-alternative-' + id(11)));
    assert.equal(await evaluate(`!!${node('group-alternative-' + id(10))}`), false);

    const readBounds = () => evaluate(`JSON.stringify((() => {
      const box = element => { const {top, bottom, left, right} = element.getBoundingClientRect(); return {top, bottom, left, right}; };
      return [${node('group-propose-alternative')}, ${node('group-toggle-alternatives')},
        ${node('group-alternative-' + id(11))}, ${node('group-outing-footer')}].map(box);
    })())`).then(JSON.parse);
    const checkBounds = async () => {
      await evaluate(`${node('group-alternative-' + id(11))}.scrollIntoView({block:'end'})`);
      const [propose, toggle, alternative, footer] = await readBounds();
      assert.ok(propose.bottom <= toggle.top + 1, 'The proposal action has its own row');
      assert.ok(toggle.bottom <= alternative.top + 1, 'The disclosure ends before the event preview');
      assert.ok(alternative.bottom <= footer.top + 1, 'The event preview can scroll above the ticket footer');
      for (const bounds of [propose, toggle, alternative]) {
        assert.ok(bounds.left >= -1 && bounds.right <= width + 1, 'Content stays within the viewport');
      }
    };
    await checkBounds();

    await evaluate(`(() => {
      const selectors = ['group-propose-alternative', 'group-other-suggestions'];
      for (const key of selectors) {
        for (const text of document.querySelector('[data-testid="' + key + '"]').querySelectorAll('[dir="auto"]')) {
          text.style.fontSize = parseFloat(getComputedStyle(text).fontSize) * 2 + 'px';
          text.style.lineHeight = '1.35';
        }
      }
      document.documentElement.dir = 'rtl';
    })()`);
    await checkBounds();

    await click('group-toggle-alternatives');
    await until(`!${node('group-alternatives-list')}`);
    assert.equal(await evaluate(`!!${node('group-my-ticket')} && !!${node('group-buy')}`), true);
    console.log('PASS outing alternative', width, 'px, after submission and at 200% text with RTL');
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
