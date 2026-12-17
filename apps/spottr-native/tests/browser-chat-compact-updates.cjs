const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {withBrowser} = require('./browser-harness.cjs');

const source = fs.readFileSync(path.resolve(__dirname, '../../pulse-app/scripts/groups.browser.cjs'), 'utf8');
const start = source.indexOf('function(){'), end = source.indexOf('}.toString()})()`', start);
const fixture = source.slice(start, end + 1);
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const node = key => `document.querySelector('[data-testid="${key}"]')`;
const poster = 'data:image/webp;base64,' + fs.readFileSync(path.resolve(__dirname, '../assets/party-event.webp')).toString('base64');

withBrowser(async ({base,call,evaluate,until,click,input,capture,delay}) => {
  await call('Page.addScriptToEvaluateOnNewDocument', {source:`{
    localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'isolated-chat-compact',user:{id:'${id(1)}',username:'Franco QA',email:'chat@example.invalid',role:'user',hasPassword:true,preferredLanguage:'en',createdAt:'2026-01-01T00:00:00Z'}}));
  }(${fixture})();(${function(darkPoster) {
    if(new URLSearchParams(location.search).get('case')!=='conversation')return;
    const qa=window.__permanentGroups,group=qa.group,plan=group.outings[0];
    const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
    const original=plan.options[0],selected={...original,eventId:qa.events[1].id,title:'Best Party QA'};
    const bright='<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect fill="#f2f2f2" width="100%" height="100%"/><text x="18" y="150" font-size="50">Panoul de control</text></svg>';
    selected.imageUrl='data:image/svg+xml,'+encodeURIComponent(bright);
    original.imageUrl=darkPoster;
    plan.options=[original,selected];plan.chosenEventId=selected.eventId;
    plan.lifecycle='event_selected';plan.decisionRound=2;
    plan.members.forEach(member=>{member.attendance='unanswered'});
    plan.confirmedCount=0;plan.readyCount=0;plan.allConfirmedReady=false;
    const day=plan.outingDate,previousDay=new Date(Date.parse(day+'T12:00:00Z')-86400000).toISOString().slice(0,10);
    const base={decisionRound:1,title:'Friday friends',city:plan.city,candidateDates:[],outingDate:previousDay,chosenEventId:original.eventId};
    const later={...base,outingDate:day,title:'Our night out',decisionRound:2};
    const chosen={...later,chosenEventId:selected.eventId};
    const shared=(option)=>({id:option.eventId,title:option.title,imageUrl:option.imageUrl,location:option.location,city:plan.city,startTime:option.startTime,endTime:qa.events[0].endTime,status:'published'});
    const row=(seq,context,patch={})=>({id:id(500+seq),requestId:id(600+seq),seq,senderId:id(2),username:'Ana QA',kind:'outing',content:'',createdAt:'2026-11-25T12:00:'+String(seq*8).padStart(2,'0')+'Z',outingId:plan.id,outingContext:context,...patch});
    const rows=[
      row(1,base,{referenceMessageId:id(501),eventId:original.eventId,event:shared(original)}),
      row(2,later),
      row(3,chosen,{referenceMessageId:id(505),eventId:selected.eventId,event:shared(selected)}),
      row(4,undefined,{kind:'text',outingId:undefined,content:'See you there.'}),
      row(5,chosen,{referenceMessageId:id(505),eventId:selected.eventId,event:shared(selected)}),
    ];
    qa.messages.splice(0,qa.messages.length,...rows.reverse());group.lastSeq=5;
  }.toString()})(${JSON.stringify(poster)});`});
  for(const expo of [true,false]) {
    const port=expo?'rn':'next',origin=expo?base:(process.env.SPOTTR_NEXT_URL||'http://127.0.0.1:8084');
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await call('Page.navigate',{url:`${origin}/groups/${id(20)}?case=conversation`});
    const update=expo?node('group-system-update-'+id(502)):node('group-system-update');
    const active=expo?node('group-event-reference-'+id(505)):`document.querySelector('[data-reference-state="chosen"]')`;
    const historical=expo?node('group-event-reference-'+id(501)):`document.querySelector('[data-reference-state="previous"]')`;
    await until(active,30000);
    await until(update);
    assert.match(await evaluate(`${update}.textContent`),/Ana QA moved .*and chose Best Party QA/);
    assert.equal(await evaluate("document.querySelectorAll('[data-testid=group-show-changes]').length"),0);
    assert.ok(await evaluate(`${historical}?.textContent.includes('Previous plan')`));
    assert.equal(await evaluate(`${active}.querySelectorAll('[aria-checked="true"],[aria-pressed="true"]').length`),0);
    assert.ok(await evaluate("document.body.innerText.includes('See you there.')"));
    await delay(300);
    await capture('grupuri-v3-'+port);
    await call('Emulation.setDeviceMetricsOverride',{width:320,height:570,deviceScaleFactor:1,mobile:true});
    await click('group-composer');
    if(!expo)await evaluate("document.documentElement.style.fontSize='200%'");
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'));
    assert.ok(await evaluate(`${node('group-messages')}.getBoundingClientRect().top < ${node('group-summary')}.getBoundingClientRect().top`));
    await capture('chat-compact-narrow-'+port);
    console.log('PASS compact update, historical destination, neutral choice, narrow viewport on',port);
  }
}).catch(error=>{console.error(error);process.exitCode=1});
