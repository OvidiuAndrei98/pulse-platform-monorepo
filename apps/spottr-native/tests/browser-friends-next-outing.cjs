// Real Friends routes (Expo Web and Next); isolation from shared accounts/API.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');
const source = fs.readFileSync(path.join(__dirname, '../../pulse-app/scripts/groups.browser.cjs'), 'utf8');
const start = source.indexOf('function(){'), end = source.indexOf('}.toString()})()`', start);
assert.ok(start >= 0 && end > start);
const fixture = source.slice(start, end + 1);
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const node = testId => `document.querySelector('[data-testid="${testId}"]')`;
const ro = process.argv.includes('--ro');
const available = [8083,8084].filter(port=>!process.argv[2]||String(port)===process.argv[2]);

withBrowser(async ({base, call, evaluate, until, click, capture, delay, errors}) => {
  await call('Page.addScriptToEvaluateOnNewDocument', {source: `if(window.top===window&&['localhost','127.0.0.1'].includes(location.hostname)&&['8084','${new URL(base).port}'].includes(location.port)){(${fixture})(); (${function () {
    const mode=new URL(location.href).searchParams.get('hub')||sessionStorage.getItem('friendsQaMode')||'one';
    sessionStorage.setItem('friendsQaMode',mode);
    const qa=window.__permanentGroups,original=window.fetch.bind(window);
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const preferredLanguage=new URL(location.href).searchParams.get('lang')==='ro'?'ro':'en';
    localStorage.setItem('i18nextLng',preferredLanguage);
    const actor={id:id(1),username:'Alex QA',email:'qa@example.invalid',role:'user',hasPassword:true,
      preferredLanguage,createdAt:'2026-01-01T00:00:00Z'};
    localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'isolated-friends',user:actor}));
    localStorage.setItem('pulse_token','isolated-friends');
    const preserve=mode==='submit'&&sessionStorage.getItem('friendsQaPlan');
    const plan=preserve?JSON.parse(preserve):qa.group.outings[0];
    plan.members=plan.members.map(person=>({...person,attendance:'unanswered',hasTicket:false,ticketState:'none'}));
    const main={...qa.group,name:'The Night Shift',activityAt:new Date().toISOString(),unread:2,
      preview:'Should we meet at the entrance?',previewAuthor:'Ana',previewKind:'text',outings:preserve?[plan]:[]};
    qa.group=main;
    const second={...main,id:id(21),name:'',unread:0,activityAt:new Date(Date.now()-86400000).toISOString(),
      previewKind:'outing',previewDate:plan.outingDate,preview:'Outing',previewAuthor:'Ana',outings:[]};
    const third={...main,id:id(22),name:'Rooftop Crew',unread:0,activityAt:new Date(Date.now()-86400000*2).toISOString(),
      previewKind:'event',preview:'AFTER DARK QA',previewAuthor:'Mihai',outings:[]};
    const event=qa.events[0];
    const photo='/party-event.webp';
    const named=['chosen','many','live','wide','missing','multi'].includes(mode);
    if(named&&!preserve) main.outings=[plan];
    const count=['zero','slow','none'].includes(mode)?0:mode==='two'||mode==='submit'?2:mode==='many'?12:1;
    qa.groups=[main,second,third,...Array.from({length:9},(_,i)=>({...third,id:id(23+i),name:'After hours '+(i+1),activityAt:new Date(Date.now()-86400000*(i+3)).toISOString()}))].slice(0,count);
    if(mode==='wide') {
      main.name='The entire very long group name with friends from across the city';
      event.title='A long event title that wraps naturally when text is enlarged';
    }
    const clock=Date.now()+3600_000;
    if(mode==='live')event.startTime=new Date(clock-60_000).toISOString();
    const item={groupId:main.id,outingId:plan.id,groupName:main.name,outingDate:plan.outingDate,endsAt:plan.expiresAt,
      city:'București',location:named?'Control Club':undefined,confirmedCount:named?2:0,myTicketState:named?'valid':undefined,proposalCount:mode==='ideas'?3:mode==='suggestion'?1:0,
      confirmedMembers:named?main.members.filter(member=>member.status==='accepted').slice(0,2):[],
      destinationStatus:mode==='cancelled'?'cancelled':named||preserve?'valid':'none',
      ...(mode==='live'?{phase:'ongoing',eventId:id(52),hasConflict:true,needsReconfirmation:true,
        lastEntryAt:new Date(clock+30_000).toISOString(),endsAt:new Date(clock+60_000).toISOString()}:{}),
      proposals:['ideas','suggestion'].includes(mode)?[event,qa.events[1]].slice(0,mode==='ideas'?2:1)
        .map((row,i)=>({title:row.title,startTime:row.startTime,imageUrl:i&&new URL(location.href).searchParams.has('noImage')?undefined:photo})):undefined,
      members:main.members.filter(member=>member.status==='accepted'),stage:mode==='live'?'ongoing':named||preserve?'upcoming':mode==='cancelled'?'replace_destination':'choosing',
      ...(named||preserve?{destination:{title:event.title,startTime:event.startTime,imageUrl:mode==='missing'?'/missing-qa-poster.webp':photo}}:{})};
    if(mode==='choosing'||mode==='cancelled')main.outings=[{...plan,chosenEventId:undefined,lifecycle:'choosing_event',options:[]}];
    qa.cards=named||preserve||mode==='choosing'||mode==='ideas'||mode==='suggestion'||mode==='cancelled'?[item]:[];
    if(mode==='multi')qa.cards.push({...item,outingId:id(134),outingDate:qa.events[2].startTime.slice(0,10),endsAt:qa.events[2].endTime,destination:{...item.destination,title:qa.events[2].title,startTime:qa.events[2].startTime}});
    if(mode==='many') {
      const another={...plan,id:id(133),groupId:third.id,title:'Rooftop date'};
      third.outings=[another];qa.cards.push({...item,groupId:third.id,outingId:another.id,groupName:third.name});
    }
    window.__friendsQA={mode,groupPolls:0,summaryPolls:0,fail:mode==='error',revoked:false,writes:[]};
    const c=window.__friendsQA;
    window.fetch=async (input,init)=>{
      const req=typeof input==='string'?new URL(input,location.href):new URL(input.url,location.href);
      const route=req.pathname.replace(/^.*\/api\/v1/,'');
      const method=init?.method??input?.method??'GET';
      const reply=(value,status=200)=>Response.json(value,{status});
      if(route==='/users/me')return reply(actor);
      if(route==='/outings/friends-summary'){
        c.summaryPolls++;
        if(mode==='slow')await new Promise(resolve=>setTimeout(resolve,1400));
        if(c.fail)return reply({error:'TEMPORARILY_UNAVAILABLE'},503);
        const cards=qa.cards.filter(item=>!c.revoked||item.groupId!==main.id);
        const alerts=mode==='live'&&!c.revoked?[{kind:'payment',groupId:main.id,outingId:id(135),eventId:id(51)}]:[];
        return reply({items:cards,hasMore:false,alerts,serverNow:new Date(mode==='live'?clock:Date.now()).toISOString()});
      }
      if(route==='/outings/groups'&&method==='GET'){
        c.groupPolls++;
        if(mode==='slow')await new Promise(resolve=>setTimeout(resolve,1400));
        if(c.fail&&(mode==='error'||mode==='zero'))return reply({error:'TEMPORARILY_UNAVAILABLE'},503);
        return reply(qa.groups.filter(g=>!c.revoked||g.id!==main.id).map(g=>({...g,outings:[]})));
      }
      if(route==='/friends')return reply(mode==='none'||c.removed?[]:[{id:id(2),username:'Ana QA'}]);
      if(route==='/friends/'+id(2)&&method==='DELETE'){
        c.removed=true;c.writes.push({route,method});return reply({});
      }
      if(route==='/outings/groups/'+main.id+'/outings'&&method==='POST'){
        const body=init?.body ? JSON.parse(init.body) : await input.clone().json();
        c.writes.push({route,eventId:body.eventId});
        if(main.outings.length)return reply(main.outings[0]);
        main.outings=[plan];qa.cards=[{...item,stage:'upcoming',destination:{title:event.title,startTime:event.startTime,imageUrl:photo}}];
        sessionStorage.setItem('friendsQaPlan',JSON.stringify(plan));return reply(plan,201);
      }
      const group=qa.groups.find(g=>route==='/outings/groups/'+g.id);
      if(group&&method==='GET')return c.revoked&&group.id===main.id?reply({error:'GROUP_ACCESS_LOST'},404):reply(group);
      if(route.startsWith('/outings/plans/')&&method==='GET'){
        const found=qa.groups.flatMap(g=>g.outings).find(row=>route==='/outings/plans/'+row.id);
        return found?reply(found):reply({error:'NOT_FOUND'},404);
      }
      return original(input,init);
    };
  }.toString()})()}`});

  for(const port of available){
    const name=(port===8083?'expo-web':'next')+(ro?'-ro':'');
    const landing=hub=>call('Page.navigate',{url:`${port===8083?base:'http://127.0.0.1:8084'}/friends?hub=${hub}&lang=${ro?"ro":"en"}`});
    const match=(testId,value)=>`(${node(testId)}?.textContent||'').includes(${JSON.stringify(value)})`;
    const one=async()=>await until(node('friends-proposal-prompt'),60000);
    const shot=async label=>{
      await evaluate('document.fonts.ready.then(()=>true)');
      await evaluate('Promise.all(Array.from(document.images,img=>img.decode().catch(()=>null))).then(()=>true)');
      await delay(350);
      await capture('friends-'+name+'-'+label);
    };
    const assertLayout=async(n)=>{
      assert.equal(await evaluate(`${node('friends-conversations')}.querySelectorAll('[data-testid^="group-row-"]').length`),n);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'));
      assert.equal(await evaluate(`Array.from(document.querySelectorAll('[data-testid=friends-next-outing-card]')).length<=1`),true);
    };
    const verifyScroll=async()=>{
      await landing('many');await until(node('group-row-'+id(31)),25000);
      const scrollPosition=port===8083?`${node('friends-scroll')}?.scrollTop`:'window.scrollY';
      const scrollDetails=`({y:${scrollPosition},h:innerHeight,height:document.documentElement.scrollHeight})`;
      // Real wheel input cancels the existing route's automatic restoration,
      // whereas programmatic scrollIntoView doesn't signal user interaction.
      await call('Input.dispatchMouseEvent',{type:'mouseWheel',x:190,y:460,deltaX:0,deltaY:1250});
      await until(`${scrollPosition}>200`);
      const beforeChat=await evaluate(scrollDetails);
      await click('group-row-'+id(31));await until(`location.pathname==='/groups/${id(31)}'`,25000);
      const during=await evaluate(scrollDetails);
      await evaluate('history.back()');
      try {
        await until(`location.pathname==='/friends' && ${node('group-row-'+id(31))} && Math.abs((${scrollPosition})-${beforeChat.y})<20`,7000);
      } catch(error) {
        console.error('Scroll diagnostics',beforeChat,during,await evaluate(scrollDetails));
        throw error;
      }
    };
    if(process.argv.includes('--navigate') || process.argv.includes('--highlights')){
      await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
      await landing('one');await one();
      await click('friends-new-plan');
      await until(node('groups-back'),30000);
      assert.equal(await evaluate(`!!${node('groups-new')}`),false);
      await click('groups-back');
      await until(`location.pathname==='/friends' && ${node('friends-manage')} && !${node('groups-back')}`,20000);
      await one();await delay(400);
      await click('friends-manage');
      await until(node('friend-remove-'+id(2)),20000);
      assert.equal(await evaluate(`!!${node('friends-sheet-manage')} || !!document.querySelector('[href="/users/me/friends"]')`),false);
      await delay(500);
      await click('friend-remove-'+id(2));
      await until(match('friend-remove-confirm',ro?'Elimină':'Remove'));
      await shot('remove-confirm');
      await click('friend-remove-cancel');
      await until(`!${node('friend-remove-confirm')}`);
      assert.equal(await evaluate('__friendsQA.writes.length'),0);
      await click('friend-remove-'+id(2));await click('friend-remove-confirm');
      await until(`!${node('friend-remove-'+id(2))} && __friendsQA.writes.length===1`);
      assert.equal(await evaluate('__friendsQA.writes[0].method'),'DELETE');
      console.log('PASS',name,'Friends → Create group → back to Friends; one list and explicit confirmation');
      if(process.argv.includes('--navigate')){
        if(errors.length)throw Error(errors.join('\\n'));
        continue;
      }
    }
    if(process.argv.includes('--highlights')){
      const widths=process.argv.includes('--desktop-only')?[1024]:[390,320,430,1024];
      for(const width of widths){
        await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
        for(const mode of ['one','choosing','suggestion','ideas','chosen','multi']){
          await landing(mode==='ideas'&&width===320?'ideas&noImage':mode);
          await until(`window.__friendsQA?.mode==='${mode}' && ${node('friends-conversations')} && ${node(mode==='one'?'friends-proposal-prompt':'friends-next-outing-card')}`,60000);
          await assertLayout(1);
          assert.equal(await evaluate(`!!${node('friends-conversations-title')}`),false);
          assert.equal(await evaluate(`!!${node('friends-see-all-outings')}`),mode==='multi');
          assert.equal(await evaluate('document.querySelectorAll("[data-testid=friends-outing-cover]").length'),mode==='ideas'?2:mode==='suggestion'?1:0);
          const expected=ro
            ? {one:'Propune o ieșire',choosing:'Unde ieșim?',suggestion:'Propus',ideas:'3 propuneri',chosen:'Ai bilet',multi:'2 vin'}
            : {one:'Propose an outing',choosing:'Where are we going?',suggestion:'Proposed',ideas:'3 suggestions',chosen:'You have a ticket',multi:'2 coming'};
          await until(match(mode==='one'?'friends-proposal-prompt':'friends-next-outing-card',expected[mode]));
          await shot(mode+'-'+width);
          if(mode==='one'&&width===390){
            await click('friends-propose-event');
            await until(`location.pathname.includes('/groups/${id(20)}/outings/new')`,30000);
            assert.equal(await evaluate('__friendsQA.writes.length'),0);
          }
          if(mode==='chosen'&&width===390){
            await click('friends-next-outing-card');
            await until(`location.pathname==='/groups/${id(20)}/outings/${id(30)}'`,25000);
          }
        }
      }
      if(errors.length)throw Error(errors.join('\\n'));
      console.log('PASS',name,'single group, choosing, comparing, selected and multiple dates',widths.join('/'));
      continue;
    }
    if(process.argv.includes('--scroll-only')){await verifyScroll();console.log('PASS',name,'scroll restoration');continue;}
    await landing('zero');await until(node('friends-empty'),60000);await until(node('friends-create-empty'));
    await until(match('friends-empty','Who are you going with?'));
    assert.equal(await evaluate(`!!${node('friends-next-outing')} || !!${node('friends-conversations')}`),false);
    const position=await evaluate(`{const a=${node('friends-empty')}.getBoundingClientRect();const heading=document.querySelector('[data-testid="friends-manage"]').getBoundingClientRect();({fraction:((a.top+a.bottom)/2-heading.bottom)/(innerHeight-78-heading.bottom), horizontal:(a.left+a.right)/2, color:getComputedStyle(${node('friends-empty')}).backgroundColor})}`);
    assert.ok(position.fraction>0.41&&position.fraction<0.49,JSON.stringify(position));
    assert.ok(Math.abs(position.horizontal-195)<3,JSON.stringify(position));
    assert.match(position.color,/rgba\(0, 0, 0, 0\)|transparent/);
    await shot('zero');
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:440,deviceScaleFactor:1,mobile:true});
    await evaluate(`{const scope=${node('friends-empty')};for(const el of scope.querySelectorAll('h2,p,[role="header"],a,button,[role="button"],div')){if(!Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim()))continue;const style=getComputedStyle(el),font=parseFloat(style.fontSize),line=parseFloat(style.lineHeight);el.style.fontSize=font*1.6+'px';if(Number.isFinite(line))el.style.lineHeight=line*1.6+'px';}}`);
    await evaluate(`${node('friends-create-empty')}.scrollIntoView({block:'center'})`);
    await until(`${node('friends-create-empty')}.getBoundingClientRect().bottom<innerHeight-68`);
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'));
    await shot('short-text');
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await evaluate('__friendsQA.fail=true');await until(`!${node('friends-empty')} && document.body?.innerText.includes('Couldn’t load your groups')`,20000);
    await evaluate('__friendsQA.fail=false;__permanentGroups.groups=[__permanentGroups.group]');
    await until(node('friends-conversations'),20000);
    assert.equal(await evaluate(`!!${node('friends-empty')}`),false);
    await landing('none');
    if(port===8083){await click('friends-find-empty');await until(node('search-screen'));}
    else {
      await until(`${node('friends-empty')}?.querySelector('button[aria-label="Find friends"]')`);
      await evaluate(`${node('friends-empty')}.querySelector('button').click()`);
      await until(`${node('friends-empty')}?.querySelector('button[aria-expanded=true]')`);
    }
    await landing('one');await one();await assertLayout(1);await shot('one');
    assert.equal(await evaluate(`!!${node('friends-empty')}`),false);
    await landing('two');await one();await assertLayout(2);await until(match('group-row-'+id(21),'Ana proposed an outing for'));
    await shot('two');
    await click('friends-propose-event');await until(node('friends-proposal-group-'+id(21)));
    assert.equal(await evaluate('__friendsQA.writes.length'),0);
    await landing('many');await until(node('friends-next-outing-card'),60000);await until(node('friends-conversations'));await assertLayout(12);
    await shot('many');
    await click('friends-see-all-outings');await until(node('friends-outing-'+id(133)));
    await delay(500);
    await click('friends-outing-'+id(133));await until(`location.pathname==='/groups/${id(22)}/outings/${id(133)}'`,25000);
    await verifyScroll();
    await landing('chosen');await until(node('friends-next-outing-card'));await assertLayout(1);await shot('one-chosen');
    await click('friends-next-outing-card');await until(`location.pathname==='/groups/${id(20)}/outings/${id(30)}'`,25000);
    await landing('choosing');await until(match('friends-next-outing-card','Where are we going?'));await shot('choosing');
    await landing('cancelled');await until(match('friends-next-outing-card','Event cancelled'));
    await landing('live');await until(match('friends-next-outing-card','Now · until'));
    await until(match('friends-private-alerts','Check payment status in Orders'));
    await until(match('friends-next-outing-card','Overlaps another outing you confirmed'));
    await until(match('friends-next-outing-card','Schedule changed'));
    await evaluate('__friendsQA.fail=true');
    await until(`document.body.innerText.includes('We couldn’t load your outings')`,20000);
    await until(match('friends-next-outing-card','Offline · updating'));
    assert.equal(await evaluate(match('friends-next-outing-card','Now · until')),false);
    assert.equal(await evaluate(`!!${node('friends-next-outing-card')} && !!${node('friends-conversations')}`),true);
    await evaluate('__friendsQA.fail=false;__friendsQA.revoked=true');
    await until(`!${node('friends-next-outing-card')} && !!${node('friends-empty')}`,20000);
    assert.equal(await evaluate(`!!${node('friends-private-alerts')}`),false);
    await landing('missing');await until(match('friends-next-outing-card','ROOF TOP QA'));
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});
    await landing('wide');await until(node('friends-next-outing-card'));
    await evaluate("document.documentElement.style.fontSize='145%'");
    await assertLayout(1);await shot('long-text');
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await landing('slow');await until(node('friends-hub'));
    if(await evaluate('__friendsQA.groupPolls===0'))await until(node('friends-groups-loading'));
    await until(node('friends-empty'));
    await landing('error');await until(`window.__friendsQA?.mode==='error' && ${node('friends-hub')} && (document.querySelector('[role=alert]') || document.body?.innerText.includes('Try again'))`);
    assert.equal(await evaluate(`!!${node('friends-empty')} || !!${node('friends-proposal-prompt')}`),false);
    await landing('two');await one();
    await click('friends-dismiss-proposal');
    await until(`!${node('friends-proposal-prompt')}`);
    await call('Page.reload');await until(node('friends-conversations'));
    await delay(350);assert.equal(await evaluate(`!!${node('friends-proposal-prompt')}`),false);
    await evaluate(`localStorage.removeItem('spottr.friends.propose.v1.${id(1)}')`);
    await landing('submit');await one();
    await click('friends-propose-event');await click('friends-proposal-group-'+id(20));await until(node('group-send-event-'+id(10)),25000);
    await click('group-send-event-'+id(10));await until(node('friends-submit-proposal'));
    assert.equal(await evaluate('__friendsQA.writes.length'),0,'Opening the picker and selecting an event did not write');
    await evaluate('history.back()');await until(`location.pathname==='/friends' && ${node('friends-proposal-prompt')}`);
    assert.equal(await evaluate('__friendsQA.writes.length'),0);
    await click('friends-propose-event');await click('friends-proposal-group-'+id(20));await until(node('group-send-event-'+id(10)));
    await click('group-send-event-'+id(10));await until(node('friends-submit-proposal'));await delay(500);await click('friends-submit-proposal');
    await until(`location.pathname==='/groups/${id(20)}/outings/${id(30)}'`,25000);
    assert.equal(await evaluate('__friendsQA.writes.length'),1);
    await landing('submit');await until(node('friends-next-outing-card'));assert.equal(await evaluate(`!!${node('friends-proposal-prompt')}`),false);
    console.log('PASS', name, 'sparse states, exact outing routes, scroll restoration, refresh/errors/revocation, dismiss and confirm proposal');
  }
}).catch(error=>{console.error(error);process.exitCode=1});
