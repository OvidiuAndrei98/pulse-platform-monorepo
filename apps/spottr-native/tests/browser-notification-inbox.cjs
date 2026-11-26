const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {withBrowser} = require('./browser-harness.cjs');

const source = fs.readFileSync(path.resolve(__dirname, '../../pulse-app/scripts/groups.browser.cjs'), 'utf8');
const start = source.indexOf('function(){'), end = source.indexOf('}.toString()})()`', start);
assert.ok(start >= 0 && end > start);
const fixture = source.slice(start, end + 1);
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const node = key => `document.querySelector('[data-testid="${key}"]')`;

withBrowser(async ({call,evaluate,click,until,capture,delay}) => {
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`(${fixture})();(${function(){
    const qa=window.__permanentGroups, original=fetch.bind(window);
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const user={id:id(1),username:'Notifications QA',email:'qa@example.invalid',role:'user',hasPassword:true,preferredLanguage:'en',createdAt:'2026-01-01T00:00:00Z'};
    localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'isolated-notifications',user}));
    const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="100"><rect width="100%" height="100%" fill="#52162d"/><path d="M0 100L40 15l40 85" fill="#ec346b"/></svg>');
    const now = Date.now();
    const exactEvent = {...qa.events[0],title:'AFTER DARK',bannerUrl:image};
    const social={id:id(200),type:'friend_event_tickets',title:'Friends with tickets',body:'',eventId:exactEvent.id,eventTitle:exactEvent.title,eventImageUrl:image,
      activityVersion:2,friendCount:2,friends:[{id:id(2),username:'Ana'},{id:id(3),username:'Mihai',avatarUrl:image}],createdAt:new Date(now-31*86400000).toISOString(),
      activityAt:new Date(now-3600000).toISOString(),isRead:true};
    const sale={id:id(201),type:'ticket_purchased',title:'Tickets',body:'',eventTitle:exactEvent.title,eventId:exactEvent.id,
      activityVersion:1,createdAt:new Date(now-300000).toISOString(),isRead:true};
    const states=window.__notificationInbox={social,sale,reads:[],responds:[],request:{id:id(203),type:'friend_request',title:'Incoming',
      body:'',activityVersion:1,actorId:id(4),actorUsername:'Ioana',friendRequestId:id(223),createdAt:new Date(now-4000).toISOString(),isRead:false}};
    const oldRequest={...states.request,id:id(202),friendRequestId:id(222),createdAt:new Date(now-9000).toISOString()};
    if(sessionStorage.getItem('notification-qa-request-retired'))states.request=null;
    const total=Number(new URL(location.href).searchParams.get('groups')??5);
    qa.groups=Array.from({length:total},(_,i)=>({...qa.group,id:id(20+i),name:i===0?'Friday plans at Control':'Conversation '+(20+i)}));
    window.fetch=(input,options={})=>{
      const route=new URL(typeof input==='string'?input:input.url,location.href).pathname.split('/api/v1')[1];
      if(route==='/notifications'){
        const items=[states.social,states.sale,states.request,oldRequest].filter(Boolean).sort((a,b)=>Date.parse(b.activityAt??b.createdAt)-Date.parse(a.activityAt??a.createdAt));
        return Promise.resolve(Response.json({items,unreadCount:items.filter(item=>!item.isRead).length,readSnapshot:'fixture-snapshot'}));
      }
      if(route?.startsWith('/notifications/')&&route.endsWith('/read')){
        const body=JSON.parse(options.body??'{}');states.reads.push(body.activityVersion);
        if(body.activityVersion===states.social.activityVersion) states.social.isRead=true;
        return Promise.resolve(Response.json({success:true}));
      }
      if(route==='/friends/requests')return Promise.resolve(Response.json(states.request?[{id:id(4),username:'Ioana',friendRequestId:states.request.friendRequestId}]:[]));
      if(route==='/friends/request/'+id(4)&&options.method==='PUT'){
        const body=JSON.parse(options.body??'{}');states.responds.push(body);
        if(!states.request||body.requestId!==states.request.friendRequestId)return Promise.resolve(Response.json({error:'stale'},{status:404}));
        const removed=states.request.id;states.request=null;
        sessionStorage.setItem('notification-qa-request-retired','1');
        return Promise.resolve(Response.json({relationship:'friends',removedNotificationIds:[removed]}));
      }
      if(route==='/events/'+exactEvent.id)return Promise.resolve(Response.json(exactEvent));
      if(/^\/events\/[^/]+\/social$/.test(route??''))return Promise.resolve(Response.json({friends:[],goingCount:0,interestedCount:0,status:'none'}));
      return original(input,options);
    };
  }.toString()})();`});

  for (const port of [8083,8084]) {
    const expo=port===8083,base=`http://127.0.0.1:${port}`;
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    for(const count of [0,1,3,5]){
      await call('Page.navigate',{url:base+'/friends?groups='+count});
      await until(node(count?'friends-conversations':'friends-create-empty'),60000);
      assert.equal(await evaluate("document.querySelectorAll('[data-testid^=group-row-]').length"),count);
      assert.equal(await evaluate("Boolean(document.querySelector('[data-testid^=friends-event-],[data-testid=groups-see-all],[data-testid=friends-all-groups]'))"),false);
    }
    await capture('friends-complete-'+port);
    await call('Page.navigate',{url:base});
    await until(node('home-notifications'),60000);
    if(expo)await click('home-notifications');
    else await evaluate(`${node('home-notifications')}.click()`);
    const row=node('notification-'+id(200)), list=node('notifications-list'), closed=node(expo?'notifications-back':'home-notifications');
    await until(`${row}?.textContent.includes('Ana and Mihai have tickets to AFTER DARK')`,60000);
    await until(`${row}?.querySelector('img,[data-testid^=notification-preview]') && ${node('notification-'+id(201))}?.textContent.includes('Your tickets for AFTER DARK are confirmed')`);
    await until(node('notification-'+id(203)));
    assert.equal(await evaluate(`Boolean(${node('notification-'+id(202))})`),false,'A previous request must not render alongside the current one');
    if(expo){
      await click('notification-accept-'+id(203));
      await until(`!${node('notification-'+id(203))}`);
      assert.equal(await evaluate('window.__notificationInbox.responds[0].requestId'),id(223));
    } else await evaluate("window.__notificationInbox.request=null;sessionStorage.setItem('notification-qa-request-retired','1')");
    await evaluate(`{const s=window.__notificationInbox.social;s.activityVersion=3;s.activityAt=new Date(Date.now()+1000).toISOString();s.friendCount=3;s.isRead=false;}`);
    if(expo){await click('notifications-back');await click('home-notifications');}
    else{
      await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await until(closed);await evaluate(`${node('home-notifications')}.click()`);
    }
    await until(`${row}?.textContent.includes('1 other friend')`);
    assert.equal(await evaluate(`Boolean(${node('notification-'+id(202))})`),false,'Refreshing must not restore a retired request');
    assert.equal(await evaluate(`document.querySelectorAll('[data-testid="notification-${id(200)}"]').length`),1);
    assert.equal(await evaluate(`${list}.querySelector('[data-testid="notification-${id(200)}"]')?.getAttribute('data-testid')`),'notification-'+id(200));
    assert.ok(await evaluate(`${row}.getBoundingClientRect().top < ${node('notification-'+id(201))}.getBoundingClientRect().top`));
    await delay(350);
    await capture('notification-inbox-social-'+port);
    await click((expo?'notification-open-':'notification-')+id(200));
    await until(`location.pathname.includes('${id(10)}')`);
    await until('window.__notificationInbox.reads.includes(3)');
    await call('Page.navigate',{url:base});
    await until(node('home-notifications'),60000);
    if(expo)await click('home-notifications');
    else await evaluate(`${node('home-notifications')}.click()`);
    await until(node('notification-'+id(201)));
    for(const request of [id(202),id(203)])assert.equal(await evaluate(`Boolean(${node('notification-'+request)})`),false,'Reload must leave both retired notices hidden');
    await click((expo?'notification-open-':'notification-')+id(201));
    await until("location.pathname==='/users/me/tickets'");
    console.log('PASS full Friends list and notification row lifecycle on',port);
  }
}).catch(error=>{console.error(error);process.exitCode=1});
