// Both clients render the same API fixtures as the App Core contract tests.
// Start Next locally with NEXT_PUBLIC_API_URL set to a local test endpoint.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {withBrowser}=require('./browser-harness.cjs');
const {expected,chatCase}=require('../../../packages/app-core/tests/fixtures/groupChatCases.cjs');
const file=fs.readFileSync(path.resolve(__dirname,'../../pulse-app/scripts/groups.browser.cjs'),'utf8');
const start=file.indexOf('function(){'),end=file.indexOf('}.toString()})()',start);
assert.ok(start>0&&end>start,'missing group session fixture');
const bootstrap=file.slice(start,end+1);

function install(renderCase){
 const number=Number(new URL(location.href).searchParams.get('chatCase'));
 if(!number)return;
 // Render an unbound share next to a cancelled plan from the same sender.
 const data=renderCase(number===43?3:number);
 if(number===43){
  const share=renderCase(7).message;
  const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  Object.assign(share,{id:uid(102),requestId:uid(202),seq:2,eventId:uid(11)});
  share.event={...share.event,id:share.eventId};
  data.messages.unshift(share);
  data.group.lastSeq=2;
 }
 const qa=window.__permanentGroups;
 Object.assign(qa.group,data.group);
 qa.messages.splice(0,qa.messages.length,...data.messages);
 localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'isolated-chat-session',user:{id:data.actor,username:'Viewer QA',email:'qa@example.invalid',role:'user',hasPassword:true,preferredLanguage:'en',createdAt:'2026-01-01T00:00:00Z'}}));
 const existing=window.fetch;
 let reads=0;
 qa.proposals=[];
 window.fetch=async(req,init)=>{
  const path=new URL(req.url||req,location.href).pathname;
  const method=init?.method||req.method||'GET';
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  if(number===37&&path.endsWith('/groups/'+data.group.id)&&++reads>1)return json({error:'OFFLINE'},503);
  if(method==='POST'&&path.endsWith('/groups/'+data.group.id+'/outings')){
   const body=JSON.parse(init?.body||await req.clone().text());
   qa.proposals.push(body);
   await new Promise(resolve=>setTimeout(resolve,200));
   if(number===39&&qa.proposals.length===1)return json({error:'PLAN_CHANGED'},409);
   const saved=renderCase(13);
   Object.assign(qa.group,saved.group);
   Object.assign(qa.messages[0],saved.message);
   if(number===38)return json({error:'TEMPORARY_FAILURE'},503);
   return json(saved.group.outings[0],201);
  }
  return existing(req,init);
 };
}
const failures=[];
withBrowser(async({base,call,evaluate,until,click,capture,errors,delay})=>{
 await call('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.protocol==="http:"){('+bootstrap+')();('+install.toString()+')('+chatCase.toString()+');}'});
 const next=process.env.GROUPS_NEXT_URL||'http://127.0.0.1:8084';
 assert.ok(['127.0.0.1','localhost'].includes(new URL(next).hostname));
 const cases=process.argv.slice(2).map(Number);
 for(const [client,origin] of [['next',next],['rn',base]]){
  for(const number of cases.length?cases:expected.map((_,i)=>i+1)){
   const [control,access,extra]=expected[number-1]??[],data=chatCase(number===43?3:number);
   const url=origin+'/groups/'+data.group.id+'?case=conversation&chatCase='+number;
   const screenshot='chat-a-'+client+'-'+String(number).padStart(2,'0');
   try{
    await call('Page.navigate',{url});
    await until("location.href==="+JSON.stringify(url)+"&&document.querySelector('[data-testid=group-messages]')",40000);
    await until(number===2?"document.querySelector('[data-testid^=group-system-update]')":number===41?"document.body.innerText.includes('Event unavailable')":"document.querySelector('[data-reference-state]')",6000);
    if(number===37)await until("document.body.innerText.includes('Offline')",14000);
    await delay(110);
    if(number===43){
     await until("document.querySelector('[data-testid=group-create-outing]')&&document.querySelector('[data-testid=group-cancelled-action]')");
     for(const width of [320,390,430]){
      await call('Emulation.setDeviceMetricsOverride',{width,height:844,mobile:true,deviceScaleFactor:1});
      await delay(400);
      const bounds=await evaluate(`['group-cancelled-action','group-create-outing'].map(key=>{
       const card=document.querySelector('[data-testid="'+key+'"]').closest('[data-reference-state]');
       const {left,right,width}=card.firstElementChild.getBoundingClientRect();
       return [left,right,width].map(Math.round);
      })`);
      assert.deepEqual(bounds[0],bounds[1],'the poster must keep both edges across actions');
      assert.equal(bounds[0][0],16);
      assert.equal(bounds[0][2],Math.round(width*(width<356?.8:.79)));
      console.log('PASS',client,width,bounds);
      await capture('same-width-'+client+'-'+width);
     }
     continue;
    }
    const dom=await evaluate(`(()=>{
     const card=document.querySelector('[data-reference-state]');
     const has=selector=>!!card?.querySelector(selector);
     return {text:card?.innerText??document.body.innerText,
       response:has('[data-testid="group-chat-response-yes"],[data-testid="group-message-response-yes"]'),
       propose:has('[data-testid="group-create-outing"]'),
       vote:has('[data-testid*="preference-"]'),
       privacy:has('[data-testid="group-reference-tickets"],[data-testid="group-chat-response-tickets"],[data-testid="group-reference-past-tickets"],[data-testid="group-cancelled-action"]'),
       selected:card?.querySelector('[aria-pressed=true]')?.getAttribute('data-testid'),
       overflow:document.documentElement.scrollWidth>innerWidth+1};
    })()`);
    assert.equal(dom.response,control==='answer',dom.text);
    assert.equal(dom.propose,control==='idea',dom.text);
    assert.equal(dom.vote,control==='vote',dom.text);
    assert.equal(dom.overflow,false);
    if(![3,35,36].includes(number))assert.equal(dom.privacy,!!access,dom.text);
    if(extra&&number!==2)assert.ok(dom.text.includes(extra),dom.text+' expected '+extra);
    if(number!==1)assert.ok(!dom.text.includes('Still coming?'));
    if([13,14].includes(number))assert.ok(!dom.selected);
    if(number===15||number===16)assert.ok(dom.selected?.endsWith(number===15?'yes':'no'));
    await capture(screenshot);
    if([7,38,39].includes(number)){
     await evaluate("for(let i=0;i<2;i++)document.querySelector('[data-testid=group-create-outing]')?.click()");
     if(number===39){
      await until("window.__permanentGroups.proposals.length===1&&document.querySelector('[data-testid=group-create-outing]')?.innerText.includes('Try again')",5000);
      await click('group-create-outing');
     }
     await until("document.querySelector('[data-reference-state=chosen]')",5000);
     const requests=await evaluate("window.__permanentGroups.proposals");
     assert.equal(requests.length,number===39?2:1);
     assert.equal(requests[0].sourceMessageId,data.message.id);
     assert.equal(await evaluate("document.querySelectorAll('[data-reference-state]').length"),1);
     assert.equal(await evaluate("document.querySelectorAll('[data-reference-state] [aria-pressed=true]').length"),0);
    }
    if(number===15){
     await click(client==='rn'?'group-chat-response-yes':'group-message-response-yes');
     await until("window.__permanentGroups.group.outings[0].members[0].attendance==='unanswered'",5000);
    }
    console.log('PASS',client,number);
   }catch(error){
    failures.push([client,number]);
    console.log('FAIL',client,number,String(error).slice(0,260));
    await capture(screenshot+'-failure');
   }
  }
 }
 await call('Page.navigate',{url:'about:blank'});
 await delay(350);
 assert.deepEqual(failures,[]);
 assert.deepEqual(errors,[]);
}).catch(e=>{console.error(e);process.exitCode=1});

