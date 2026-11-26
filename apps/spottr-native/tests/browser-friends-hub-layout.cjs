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
const node = key => `document.querySelector('[data-testid="${key}"]')`;

withBrowser(async ({call, evaluate, until, click, capture, delay}) => {
  await call('Page.addScriptToEvaluateOnNewDocument', {source: `
    (${fixture})();
    (${function () {
      const mode = new URL(location.href).searchParams.get('hub');
      const qa = window.__permanentGroups, original = window.fetch.bind(window);
      const key = 'spottr-native.session.v1';
      const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
      const user = { id: id(1), username: 'Franco QA', email: 'group1@example.invalid',
        role: 'user', hasPassword: true, preferredLanguage: 'en', createdAt: '2026-01-01T00:00:00Z' };
      if (mode === 'guest') {
        localStorage.removeItem('pulse_token');
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify({version: 1, token: 'isolated-friends-hub', user}));
      }
      qa.group.name = 'Friday plans at Control';
      qa.groups = [qa.group, ...[21, 22, 23, 24].map(n => ({...qa.group, id: id(n),
        name: n === 24 ? 'An older invitation' : 'Conversation ' + n,
        status: n === 24 ? 'pending' : 'accepted', preview: '', outings: []}))];
      const longName = 'A very long custom group name with its entire original wording';
      if (mode === 'edge') {
        qa.group.name = longName;
        qa.group.preview = longName + ' in the most recent message';
        qa.group.unread = 3;
        qa.group.activityAt = new Date().toISOString();
        qa.groups[1].name = '';
        qa.groups[1].members = [{userId:id(1),username:'Franco QA', status:'accepted'},
          ...[2, 3, 4].map(n => ({userId:id(n),username:'Username ' + n, status:'accepted'}))];
      }
      const social = qa.events.slice(0, 2).map(event => ({
        activityType: 'friend_ticket', occurredAt: new Date().toISOString(),
        actorId: id(2), actorUsername: 'Ana QA', actorAvatarUrl: event.bannerUrl,
        eventId: event.id, eventTitle: event.title, eventBannerUrl: event.bannerUrl,
        eventStartTime: event.startTime, eventEndTime: event.endTime, eventLocation: event.locationName,
      }));
      if (mode === 'edge' || mode === 'capped') {
        social[1].eventBannerUrl = undefined;
        social.push(...[3, 4, 5, 6].map(n=>({...social[0], actorId:id(n)})));
        social.push({...social[0], actorId:id(2), activityType:'friend_going'});
        social.push({...social[0], actorId:id(7), activityType:'friend_going'});
      }
      if (mode === 'capped') while (social.length < 40) social.push({...social[0], actorId: id(100+social.length)});
      if (mode === 'media') {
        const portrait = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="900"><rect width="400" height="900" fill="#eee"/></svg>';
        social[0].eventBannerUrl = 'data:image/svg+xml,' + encodeURIComponent(portrait);
        social[1].eventBannerUrl = location.origin + '/missing-friends-qa-poster.png';
      }
      window.fetch = (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.url, location.href);
        if (url.pathname.endsWith('/api/v1/friends/requests')) {
          return Promise.resolve(Response.json([{id: id(4), username: 'Ioana QA'}]));
        }
        if (url.pathname.endsWith('/api/v1/outings/groups')) {
          if (mode === 'error') return Promise.resolve(Response.json({error: 'TEMPORARY_FAILURE'}, {status: 503}));
          if (mode === 'empty') return Promise.resolve(Response.json([]));
          if (mode === 'single') return Promise.resolve(Response.json([qa.group]));
          if (mode === 'edge') return Promise.resolve(Response.json([qa.group, qa.groups[1], qa.groups[4]]));
        }
        if (url.pathname.endsWith('/api/v1/feed')) {
          if (mode === 'feed-error') return Promise.resolve(Response.json({error:'TEMPORARY_FAILURE'},{status:503}));
          if (mode === 'loading') return new Promise(resolve=>setTimeout(()=>resolve(Response.json(social)), 1200));
          return Promise.resolve(Response.json(mode === 'empty' || mode === 'single' ? [] : social));
        }
        return original(input, init);
      };
    }.toString()})();`
  });

  for (const port of [8083, 8084]) {
    const expo = port === 8083;
    const create = 'friends-new-plan';
    const all = expo ? 'friends-all-groups' : 'groups-see-all';
    const base = `http://127.0.0.1:${port}`;
    const inbox = node('friends-conversations');
    const firstEvent = node('friends-event-' + id(10));
    const secondEvent = node('friends-event-' + id(11));
    const scroller = expo ? node('friends-scroll') : 'document.scrollingElement';
    const nav = expo ? node('tab-bar') : "document.querySelector('[data-bottom-nav-glass]')";
    const open = hub => call('Page.navigate', {url: base + '/friends' + (hub ? '?hub=' + hub : '')});
    const viewport = (width, height = 844) => call('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile: width < 600});
    const navigateBack = () => evaluate('history.back()');
    const wheel = deltaY => call('Input.dispatchMouseEvent', {type:'mouseWheel', x:150, y:430, deltaX:0, deltaY});
    const assertInbox = async count => {
      const geometry = await evaluate(`(() => {
        const inbox = ${node('friends-conversations')}, action = ${node(all)};
        const rows = [...inbox.querySelectorAll('[data-testid^="group-row-"]')];
        const bounds = inbox.getBoundingClientRect();
        return {rows: rows.length, height: bounds.height, content: rows.at(-1).getBoundingClientRect().bottom - bounds.top,
          seeAllAbove: action.getBoundingClientRect().bottom <= bounds.top,
          plainBackground: ['transparent','rgba(0, 0, 0, 0)'].includes(getComputedStyle(inbox).backgroundColor)};
      })()`);
      assert.equal(geometry.rows, count);
      assert.ok(Math.abs(geometry.height - geometry.content) <= 1 && geometry.height <= count * 104);
      assert.ok(geometry.seeAllAbove && geometry.plainBackground);
    };
    const photoBounds = id => evaluate(`(() => { const r = ${node('friends-event-' + id + '-photo')}.getBoundingClientRect(); return {width:r.width,height:r.height}; })()`);
    for (const width of [320, 390, 402, 1024]) {
      await viewport(width, width === 402 ? 874 : 844);
      await open();
      await until(firstEvent, 120000);
      await until(inbox, 15000);
      await until(`${node('friends-manage')}.getAttribute('aria-label')?.includes('1 friend request')`);
      assert.deepEqual(await evaluate(`[...${inbox}.querySelectorAll('[data-testid^="group-row-"]')].map(row => row.dataset.testid)`), [24, 20, 21].map(n => 'group-row-' + id(n)));
      assert.equal(await evaluate(`${node(create)}.getAttribute('aria-label')`), 'Create group');
      assert.equal(await evaluate(`${node(all)}.textContent.trim()`), 'See all');
      assert.ok(await evaluate(`(() => {
        const buttons = [${node(create)},${node('friends-manage')}].map(node => node.getBoundingClientRect());
        return buttons.every(rect => rect.width >= 44 && rect.height >= 44 && rect.right <= innerWidth)
          && Math.abs(buttons[0].width-buttons[1].width) <= 1 && Math.abs(buttons[0].y-buttons[1].y) <= 1;
      })()`));
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
      await assertInbox(3);
      assert.deepEqual(await photoBounds(id(10)), await photoBounds(id(11)));
      if (width === 320 || width === 390 || width === 402) {
        await evaluate('document.fonts.ready.then(() => true)');
        await delay(280);
        await capture('friends-redesign-' + width + '-' + port);
      }
      if (width === 390) {
        await click('friends-manage');
        await until(expo ? node('friends-sheet') : 'document.querySelector(\'[role="dialog"]\')');
        await open();
        await until(node(create));
        await click(create);
        await until(node('group-name'), 60000);
        await navigateBack();
        await until(inbox);
        await wheel(75);
        await until(`${scroller}.scrollTop >= 70`);
        await click('group-row-' + id(20));
        await until(node('group-summary'), 60000);
        await navigateBack();
        await until(inbox);
        await until(`${scroller}.scrollTop >= 70 && ${scroller}.scrollTop <= 80`);
        await wheel(900);
        await until(`${secondEvent}.getBoundingClientRect().bottom <= ${nav}.getBoundingClientRect().top`);
        await click('friends-event-' + id(11));
        await until(`location.pathname.includes('${id(11)}')`);
        await navigateBack();
        await until(secondEvent);
        await until(`${secondEvent}.getBoundingClientRect().bottom <= ${nav}.getBoundingClientRect().top`);
      }
    }
    await viewport(390, 1300);
    await open('single');
    await until(node(all), 60000);
    await assertInbox(1);
    await click(all);
    await until(node('groups-screen'), 60000);

    await viewport(320);
    await open('edge');
    await until(firstEvent);
    await assertInbox(3);
    const longRow = node('group-row-' + id(20));
    const autoRow = node('group-row-' + id(21));
    assert.ok(await evaluate(`${longRow}.textContent.includes('A very long custom group name with its entire original wording')`));
    assert.ok(await evaluate(`${autoRow}.textContent.includes('Username 2, Username 3, Username 4')`));
    assert.ok(await evaluate(`${longRow}.querySelector('[data-testid="friends-group-time"]').getBoundingClientRect().right <= innerWidth - 8`));
    assert.ok(await evaluate(`${firstEvent}.textContent.includes('5 friends have tickets · 1 other friend is going')`));
    assert.deepEqual(await photoBounds(id(10)), await photoBounds(id(11)));
    if (!expo) {
      await evaluate("document.documentElement.style.fontSize='200%'");
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
      await capture('friends-redesign-large-text-' + port);
      await evaluate("document.documentElement.dir='rtl'");
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'));
    }
    await open('media');
    await until(firstEvent);
    const mediaBox = await photoBounds(id(10));
    await until(`${node('friends-event-' + id(10) + '-photo')}.querySelector('img')?.naturalWidth === 400`);
    await wheel(900);
    await until(`${secondEvent}.getBoundingClientRect().bottom <= ${nav}.getBoundingClientRect().top`);
    await until(`!${node('friends-event-' + id(11) + '-photo')}.querySelector('img')`);
    assert.deepEqual(await photoBounds(id(10)), mediaBox);
    assert.deepEqual(await photoBounds(id(11)), mediaBox);
    await open('capped');
    await until(`${firstEvent}?.textContent.includes('Friends have tickets or are going')`);
    await open('loading');
    await until(node('friends-events-loading'));
    await until(firstEvent);
    await open('empty');
    await until(node('friends-create-empty'));
    assert.equal(await evaluate(`!!${node(all)}`), false);
    await click('friends-create-empty');
    await until(node('group-name'), 60000);
    await open('error');
    await until(`${node('friends-hub')}?.textContent.includes('load your groups')`, 35000);
    await until(firstEvent);
    assert.ok(await evaluate(`Boolean(${node('friends-hub')}.querySelector('[data-testid="status-notice-retry"],[role="alert"] button'))`));
    await open('feed-error');
    await until(inbox);
    await until(`Boolean(${node('friends-hub')}.querySelector('[data-testid="status-notice-retry"],[role="alert"] button'))`, 35000);
    await open('guest');
    await until(`${node('friends-hub')}?.textContent.includes('Sign in')`, 35000);
    assert.equal(await evaluate(`!!${node('friends-manage')}`), false);
    console.log('PASS Friends redesign, navigation, scrolling and partial data on', port);
  }
}).catch(error => { console.error(error); process.exitCode = 1; });
