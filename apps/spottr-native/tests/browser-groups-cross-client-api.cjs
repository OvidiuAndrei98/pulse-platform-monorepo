// Start the opt-in TestFriendsBrowserFixtureServer on its isolated database.
// Each application has a distinct origin, bearer and browser storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {withBrowser} = require('./browser-harness.cjs');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../api/.tmp/friends-browser-fixture.json'), 'utf8'));
const next = process.env.GROUPS_NEXT_URL || 'http://127.0.0.1:8084';
assert.equal(fixture.testOnly, true);
assert.equal(fixture.baseUrl, 'http://127.0.0.1:8086');
assert.ok(/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(next));

async function api(actor, route, expected = 200) {
  const res = await fetch(fixture.baseUrl + '/api/v1/outings/' + route, {
    headers:{authorization:'Bearer ' + fixture.actors[actor].token}, redirect:'error',
  });
  assert.equal(res.status, expected, route);
  return res.json();
}

// All group, plan, chat and friend reads and writes go to the local Go handlers.
// Account bootstrap and unrelated services are isolated from the network.
function install(fixture, nativeOrigin, webOrigin) {
  if (window !== window.top || ![nativeOrigin,webOrigin].includes(location.origin)) return;
  const person = fixture.actors[location.origin === nativeOrigin ? 0 : 1];
  const {token,...actor} = person;
  const user = {...actor,role:'user',hasPassword:true,preferredLanguage:'en',createdAt:'2026-01-01T00:00:00Z'};
  localStorage.setItem('spottr-native.session.v1', JSON.stringify({version:1,token,user}));
  localStorage.setItem('pulse_token',token);
  localStorage.setItem('i18nextLng','en');
  if (location.origin === webOrigin) {
    document.addEventListener('DOMContentLoaded',()=>{
      const style=document.createElement('style');
      style.textContent='nextjs-portal{display:none!important}';
      document.head.append(style);
    });
  }
  const original = fetch.bind(window);
  window.__crossRequests = [];
  window.fetch = async (input,init = {}) => {
    const url = new URL(typeof input === 'string'? input : input.url,location.href);
    if (!url.pathname.includes('/api/v1/')) {
      if (url.origin !== location.origin && url.origin !== fixture.baseUrl) return Response.error();
      return original(input,init);
    }
    const route = url.pathname.split('/api/v1')[1];
    if (/^\/(outings|events|friends|feed)(\/|$)/.test(route)) {
      const headers = new Headers(init.headers || input.headers);
      headers.set('authorization','Bearer ' + token);
      const response = await original(fixture.baseUrl + '/api/v1' + route + url.search,{...init,headers,redirect:'error'});
      window.__crossRequests.push({route,method:init.method || 'GET',status:response.status});
      return response;
    }
    if (route === '/users/me') return Response.json(user);
    if (route === '/notifications') return Response.json({items:[],unreadCount:0});
    if (route === '/wardrobe/mine') return Response.json({deposits:[],staffAccess:false});
    if (route === '/users/me/billing-details') return Response.json({details:null});
    return Response.json([]);
  };
}

withBrowser(async ({base,call,evaluate,until,click,capture,errors,delay})=>{
  const status = await (await fetch(fixture.baseUrl+'/__fixture/status',{redirect:'error'})).json();
  assert.deepEqual(status,{testOnly:true,database:'spottr_security_test'});
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'('+install.toString()+')('+[fixture,base,next].map(x=>JSON.stringify(x)).join(',')+')'});
  const el = key => 'document.querySelector(\'[data-testid="'+key+'"]\')';
  const open = async (origin,route,ready) => {
    await call('Page.navigate',{url:origin+route});
    await until('location.origin==='+JSON.stringify(origin)+' && '+el(ready),70000);
    await delay(400);
  };
  const press = async key => {
    await until(el(key),30000);
    await delay(450);
    await click(key);
  };
  const shot = async name=>{await delay(400);await capture('friends-cross-'+name)};
  const saved = suffix => until('window.__crossRequests?.some(x=>x.method==="POST" && x.route.endsWith('+JSON.stringify(suffix)+') && x.status<300)',25000);
  try {
    await open(base,'/friends','friends-new-plan');
    await press('friends-new-plan');
    await press('group-friend-'+fixture.actors[1].id);
    await press('group-friend-'+fixture.actors[2].id);
    await press('group-create');
    await until(el('group-add'),30000);
    const id = await evaluate('location.pathname.split("/")[2]');
    assert.match(id,/^[a-f0-9-]{36}$/);
    const route = '/groups/'+id;
    const group = actor=>api(actor,'groups/'+id);
    const created = await group(0);
    assert.equal(created.members.filter(member=>member.status==='pending').length,2);
    assert.equal(created.outings.length,0);
    console.log('PASS Expo created a group with two pending invitations and no outing');

    await open(next,route,'group-accept');
    assert.equal(await evaluate('!!'+el('group-messages')),false);
    await shot('next-pending');
    await press('group-accept');
    await until(el('group-messages'),30000);
    assert.equal((await group(1)).status,'accepted');
    console.log('PASS Next accepted the invitation before accessing chat');

    await open(base,route,'group-add');
    await press('group-add');
    await press('group-open-events');
    await press('group-send-event-'+fixture.eventIds[1]);
    await until(el('group-create-outing'),30000);
    await shot('native-share');
    assert.equal((await group(0)).outings.length,0);
    const messages = async actor=>(await api(actor,'groups/'+id+'/messages')).items;
    const source = (await messages(1)).find(m=>m.kind==='event'&&m.eventId===fixture.eventIds[1]);
    assert.ok(source && !source.outingId);
    console.log('PASS Native share created a single message and left the night undecided');

    await open(next,route,'group-create-outing');
    await press('group-create-outing');
    await until(el('group-message-response-yes'),30000);
    await press('group-message-response-yes');await saved('/attendance');
    await shot('next-answered');
    const chosen = (await group(0)).outings;
    assert.equal(chosen.length,1);
    const plan = chosen[0];
    assert.equal(plan.chosenEventId,fixture.eventIds[1]);
    assert.equal(plan.options[0].referenceMessageId,source.id);
    assert.equal(plan.members.find(m=>m.userId===fixture.actors[1].id).attendance,'yes');
    assert.equal(plan.members.find(m=>m.userId===fixture.actors[0].id).attendance,'unanswered');
    const after = await messages(0);
    assert.equal(after.filter(m=>m.eventId===fixture.eventIds[1]).length,1);
    assert.equal(after.find(m=>m.id===source.id).outingId,plan.id);
    console.log('PASS Next converted the original event in place and answered independently');

    await open(base,route,'group-chat-response');
    await shot('native-chosen');
    await press('group-chat-response-no');await saved('/attendance');
    const current=(await group(1)).outings[0];
    assert.equal(current.members.find(m=>m.userId===fixture.actors[1].id).attendance,'yes');
    assert.equal(current.members.find(m=>m.userId===fixture.actors[0].id).attendance,'no');
    assert.equal((await group(2)).outings.length,0);
    await api(2,'groups/'+id+'/messages',404);
    await api(2,'plans/'+plan.id,404);
    console.log('PASS Expo answered separately and the pending account could access neither history nor plan');
    await open(next,'/friends','friends-next-outing-card');
    await shot('next-friends');
    await press('friends-see-all-outings');
    await press('friends-outing-'+plan.id);
    await until('location.pathname==='+JSON.stringify(route+'/outings/'+plan.id),30000);
    console.log('PASS Next Friends opens the correct outing among several groups');
    assert.deepEqual(errors,[]);
    await call('Page.navigate',{url:'about:blank'});
    await delay(500);
  } catch (error) {
    await shot('failure');
    console.error(await evaluate('window.__crossRequests?.slice(-8)'));
    throw error;
  }
}).catch(error=>{console.error(error);process.exitCode=1});

