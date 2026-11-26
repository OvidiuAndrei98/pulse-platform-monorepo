// Run both local Friends screens with the same account and controlled group polls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');

const source = fs.readFileSync(path.join(__dirname, '../../pulse-app/scripts/groups.browser.cjs'), 'utf8');
const start = source.indexOf('function(){'), end = source.indexOf('}.toString()})()`', start);
assert.ok(start >= 0 && end > start);
const fixture = source.slice(start, end + 1);
const actor = '00000000-0000-4000-8000-000000000001';
const group = '00000000-0000-4000-8000-000000000020';
const secondGroup = '00000000-0000-4000-8000-000000000021';
const row = `document.querySelector('[data-testid="group-row-${group}"]')`;
const auth = JSON.stringify({ version: 1, token: 'isolated-permanent-groups', user: {
  id: actor, username: 'Franco QA', email: 'group1@example.invalid', role: 'user',
  hasPassword: true, preferredLanguage: 'en', createdAt: '2026-01-01T00:00:00Z',
}});

withBrowser(async ({call, until, evaluate, click, delay}) => {
  await call('Page.addScriptToEvaluateOnNewDocument', {source:
    `localStorage.setItem('spottr-native.session.v1', ${JSON.stringify(auth)}); (${fixture})(); (${function () {
      const original = window.fetch.bind(window);
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
      const first = window.__permanentGroups.group;
      const second = {...first, id: first.id.slice(0, -1) + '1', name: 'Balcony QA', outings: [], lastSeq: 1};
      first.outings = [];
      first.lastSeq = 1;
      const text = window.__permanentGroups.messages.find(message => message.kind === 'text');
      const fail = () => Response.json({error:'TEMPORARY_FAILURE'}, {status:503});
      window.pollMode = 'ok';
      window.completedGroupPolls = 0;
      window.failedListPolls = 0;
      window.failedDetailPolls = 0;
      window.fetch = async (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input.url, location.href);
        const groupPath = '/api/v1/outings/groups/';
        const selected = [first, second].find(item => url.pathname === groupPath + item.id);
        if (selected && (!init?.method || init.method === 'GET')) {
          if (selected === first && window.holdFirstDetail) {
            window.holdFirstDetail = false;
            await new Promise(resolve => {window.releaseFirstDetail = resolve;});
            window.failedDetailPolls++;
            return fail();
          }
          if (selected === second && window.holdSecondDetail) {
            await new Promise(resolve => {window.releaseSecondDetail = resolve;});
          }
          return Response.json(selected);
        }
        const owner = [first, second].find(item => url.pathname === groupPath + item.id + '/messages');
        if (owner && (!init?.method || init.method === 'GET')) {
          return Response.json({items:[{...text,content:owner === first ? 'Meet at the entrance QA' : 'Meet on the balcony QA'}],hasMore:false,revision:1});
        }
        if (url.pathname === groupPath + second.id + '/read') return Response.json({ok:true});
        if (!url.pathname.endsWith('/api/v1/outings/groups')) return original(input, init);
        const mode = window.pollMode;
        await pause(250);
        const response = mode === 'failed' ? fail() : Response.json(mode === 'revoked' ? [] : [first,second]);
        if (mode === 'failed') window.failedListPolls++;
        window.completedGroupPolls++;
        return response;
      };
    }.toString()})(); `});
  for (const port of [8083,8084]) {
    await call('Page.navigate', {url: `http://localhost:${port}/friends?case=conversation`});
    await until(row, 60000);
    await evaluate(`window.originalRow = ${row}; window.pollMode = 'failed'; window.baseline = completedGroupPolls`);
    await until('completedGroupPolls > baseline', 18000);
    await delay(350);
    assert.equal(await evaluate(`window.originalRow.isConnected && window.originalRow === ${row}`), true, port + ' transient failure unmounted the cached group');
    await evaluate("window.pollMode = 'ok'; window.baseline = completedGroupPolls");
    await until('completedGroupPolls > baseline', 18000);
    assert.equal(await evaluate(`window.originalRow === ${row}`), true, port + ' recovery unmounted the cached group');
    const chat = "document.querySelector('[data-testid=friend-group]')";
    const noGenericError = container => `!Array.from((${container}).querySelectorAll('[role=alert]')).some(node => node.checkVisibility() && node.innerText.trim()) &&
      !/try again|failed to load|couldn.t load|refresh failed|check your connection/i.test((${container}).innerText)`;
    const goBack = async () => {
      await evaluate('history.back()');
      await until(`location.pathname === '/friends' && ${row}`, 12000);
    };
    await click('group-row-' + group);
    await until(`${chat}?.innerText.includes('Meet at the entrance QA')`, 18000);
    await evaluate("window.holdFirstDetail = true");
    await until('typeof releaseFirstDetail === "function"', 18000);
    await evaluate("window.pollMode = 'failed'; window.failedBaseline = failedListPolls");
    await goBack();
    await evaluate("releaseFirstDetail()");
    await until('failedDetailPolls > 0 && failedListPolls > failedBaseline', 18000);
    await delay(120);
    const friends = "document.querySelector('[data-testid=friends-hub]')";
    assert.equal(await evaluate(`${row} && ${noGenericError(friends)}`), true, port + ' Friends showed the error from the conversation or lost its rows');
    // Hold the other group's fresh read so its success cannot conceal a stray
    // error left by the conversation we just popped.
    await evaluate("window.holdSecondDetail = true; window.pollMode = 'ok'");
    await click('group-row-' + secondGroup);
    await until(`typeof releaseSecondDetail === "function" && ${chat}?.innerText.includes('Balcony QA')`, 18000);
    assert.equal(await evaluate(noGenericError(chat)), true, port + ' unrelated group displayed the first group’s error');
    await evaluate('window.holdSecondDetail = false; releaseSecondDetail()');
    await until(`${chat}?.innerText.includes('Meet on the balcony QA')`, 12000);
    await goBack();
    // Returning to the first group must display its messages before any new
    // detail or messages response, even if this follow-up read fails again.
    await evaluate('window.releaseFirstDetail = null; window.holdFirstDetail = true');
    await click('group-row-' + group);
    await until(`typeof releaseFirstDetail === "function" && ${chat}?.innerText.includes('Meet at the entrance QA')`, 18000);
    await evaluate('releaseFirstDetail()');
    await until('failedDetailPolls >= 2', 12000);
    await delay(100);
    assert.equal(await evaluate(`${chat}?.innerText.includes('Meet at the entrance QA')`), true, port + ' returning to chat hid a cached message');
    await goBack();
    await evaluate("window.pollMode = 'revoked'");
    await until(`!${row}`, 18000);
    console.log('PASS', port, 'Friends → group → Back with a late detail 503 and a list 503, unrelated chat clean, cached message on revisit, membership removal');
  }
}).catch(error => {console.error(error); process.exitCode = 1;});
