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
const bootstrap=file.slice(start,end+1)
 .replace("preferredLanguage:'en'","preferredLanguage:new URL(location.href).searchParams.get('lang')||'en'")
 .replace("setItem('i18nextLng','en')","setItem('i18nextLng',user.preferredLanguage)");

function install(renderCase){
 const number=Number(new URL(location.href).searchParams.get('chatCase'));
 if(!number)return;
 if(number>=51){
  const delta=Date.parse('2026-12-22T18:00Z')-Date.now(),clock=Date.now;
  Date.now=()=>clock()+delta;
 }
 // Compare two cards from one sender, varying the actions or the title length.
 const data=renderCase(number===50?2:number>=46?10:number===43?3:number===44?7:number===45?9:number);
 if(number===9||number===45){
  // The outing may already contain the very same event from an earlier share.
  const first=renderCase(10).message;
  first.id=first.referenceMessageId='00000000-0000-4000-8000-000000000102';
  first.requestId='00000000-0000-4000-8000-000000000202';
  const option=data.group.outings[0].options[0];
  if(number===45)option.eventId=data.event.id;
  else option.title='First idea QA';
  option.referenceMessageId=first.id;
  first.eventId=first.event.id=option.eventId;
  first.event.title=option.title;
  data.group.lastSeq=data.message.seq=2;
  data.messages.push(first);
 }
 if(number===43||number===44){
  const share=renderCase(7).message;
  const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  Object.assign(share,{id:uid(102),requestId:uid(202),seq:2,eventId:uid(11)});
  share.event={...share.event,id:share.eventId};
  if(number===44)share.event.title='Midnight City Sessions';
  data.messages.unshift(share);
  data.group.lastSeq=2;
 }
 if(number===50){
  delete data.message.outingContext.previousDate;
  delete data.message.outingContext.change;
 }else if(number>=46){
  const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const plan=data.group.outings[0],option=plan.options[0],count=number===46?4:number===47?3:2;
  if(number!==47)plan.ownerId=data.actor;
  plan.previousEvents=[{eventId:option.eventId,title:'ROOF TOP',changedAt:data.message.createdAt,hasTicket:false}];
  const options=[],messages=[];
  for(let i=0;i<count;i++){
   const event={...data.event,id:uid(10+i),title:['ROOF TOP','Lost Night','Room 02','After Dark'][i]};
   const id=uid(101+i);
   messages.unshift({...data.message,id,seq:1+i,event,eventId:event.id,referenceMessageId:id,requestId:uid(201+i)});
   options.push({...option,eventId:event.id,title:event.title,referenceMessageId:id,totalPriceRon:i?50:85.9,reactions:i?[]:[{userId:uid(2),answer:'yes'}]});
  }
  plan.options=options;
  if(number>=51){
   const members=['Me','Mara','Alex','Dan'];
   for(const target of [plan,data.group]){
    target.members=members.map((username,i)=>({...target.members[0],userId:uid(i+1),username,avatarUrl:undefined}));
   }
   options.forEach((item,i)=>{
    const meta={location:i?'Sephora':'BARTINI Rooftop',startTime:i?'2026-12-25T22:30:00Z':'2026-12-25T20:00:00Z'};
    Object.assign(item,meta,{reactions:(i?[4]:[1,2,3]).map(n=>({userId:uid(n),answer:'yes'}))});
    Object.assign(messages[1-i].event,meta);
   });
  }
  if(number===46)for(let i=5;i<=17;i++)messages.unshift({id:uid(100+i),requestId:uid(200+i),senderId:uid(2),username:'Alex',kind:'text',seq:i,content:'Message '+i,createdAt:data.message.createdAt});
  if(number===49)messages.pop(); // The first reference is on a different page.
  data.messages=messages;
  data.group.lastSeq=messages[0].seq;
 }
 const qa=window.__permanentGroups;
 Object.assign(qa.group,data.group);
 qa.messages.splice(0,qa.messages.length,...data.messages);
 localStorage.setItem('spottr-native.session.v1',JSON.stringify({version:1,token:'isolated-chat-session',user:{id:data.actor,username:'Viewer QA',email:'qa@example.invalid',role:'user',hasPassword:true,preferredLanguage:number===52?'ro':'en',createdAt:'2026-01-01T00:00:00Z'}}));
 const existing=window.fetch;
 let reads=0;
 qa.proposals=[];
 qa.ballotPosts=[];
 window.fetch=async(req,init)=>{
  const path=new URL(req.url||req,location.href).pathname;
  const method=init?.method||req.method||'GET';
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  if(number>=51&&method==='POST'&&/\/(vote|attendance|choose)$/.test(path)){
   const body=JSON.parse(init?.body||await req.clone().text());
   qa.ballotPosts.push({...body,action:path.split('/').pop()});
   await new Promise(resolve=>setTimeout(resolve,130));
   if(qa.rejectNext||body.revision!==qa.group.outings[0].revision){
    qa.rejectNext=false;
    return json({error:'PLAN_CHANGED'},409);
   }
  }
  if(number===37&&path.endsWith('/groups/'+data.group.id)&&++reads>1)return json({error:'OFFLINE'},503);
  if(method==='POST'&&path.endsWith('/groups/'+data.group.id+'/outings')){
   const body=JSON.parse(init?.body||await req.clone().text());
   qa.proposals.push(body);
   await new Promise(resolve=>setTimeout(resolve,200));
   if(number===9||number===45){
    const plan=qa.group.outings[0];
    if(number===45)Object.assign(qa.messages[0],{outingId:plan.id,referenceMessageId:plan.options[0].referenceMessageId});
    return json(plan);
   }
   if(number===39&&qa.proposals.length===1)return json({error:'PLAN_CHANGED'},409);
   const saved=renderCase(13);
   Object.assign(qa.group,saved.group);
   Object.assign(qa.messages[0],saved.message);
   if(number===38)return json({error:'TEMPORARY_FAILURE'},503);
   return json(saved.group.outings[0],201);
  }
  if(number===9&&method==='POST'&&path.endsWith('/plans/'+qa.group.outings[0].id+'/proposals')){
   const body=JSON.parse(init?.body||await req.clone().text());
   qa.proposals.push(body);
   const plan=qa.group.outings[0];
   plan.options.push(renderCase(10).group.outings[0].options[0]);
   Object.assign(qa.messages[0],{outingId:plan.id,referenceMessageId:body.sourceMessageId});
   plan.revision++;
   qa.group.revision++;
   return json({ok:true});
  }
  return existing(req,init);
 };
}

async function verifyChatVotes({number,client,call,capture,until,click,evaluate,delay,id,q,ballot,toggle}){
 const label='vote-'+client+'-';
 const posts='window.__permanentGroups.ballotPosts';
 const measure=()=>evaluate("(()=>{const r=id=>document.querySelector('[data-testid='+id+']').getBoundingClientRect();"+
  "const a=r('group-vote-head'),b=r('group-proposal-"+id(10)+"'),c=r('group-proposal-"+id(11)+"'),d=r('group-vote-circle-"+id(10)+"');"+
  "return {x:b.left,w:b.width,h:b.height,head:a.width,top:a.top,dy:b.top-a.top,gap:c.top-b.bottom,diameter:d.width,bar:r('group-vote-track-"+id(10)+"').width,"+
  "fills:[r('group-vote-fill-"+id(10)+"').width,r('group-vote-fill-"+id(11)+"').width],overflow:document.documentElement.scrollWidth>innerWidth+1}})()");
 const tap=async(test,drag=false)=>{
  const p=await evaluate("(()=>{const b="+q(test)+".getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()");
  const mouse=type=>call('Input.dispatchMouseEvent',{type,...p,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
  await mouse('mousePressed');
  if(drag){p.y-=48;await mouse('mouseMoved')}
  await mouse('mouseReleased');
 };
 const keypress=async(test,key)=>{
  await evaluate(q(test)+'.focus()');
  assert.ok(await evaluate('document.activeElement==='+q(test)));
  const props={key,code:key===' '?'Space':'Enter',windowsVirtualKeyCode:key===' '?32:13};
  await call('Input.dispatchKeyEvent',{type:'keyDown',text:key===' '?' ':'\r',...props});
  await call('Input.dispatchKeyEvent',{type:'keyUp',...props});
 };
 const shot=async(name,width=390,height=411)=>{
  await delay(430);
  const m=await measure();
  console.log(client,name,JSON.stringify(m));
  const result=await call('Page.captureScreenshot',{format:'png',clip:{x:0,y:Math.round(m.top)-17,width,height,scale:1}});
  fs.writeFileSync(path.resolve(__dirname,'../artifacts/'+label+name+'.png'),Buffer.from(result.data,'base64'));
  return m;
 };
 const near=(a,b)=>assert.ok(Math.abs(a-b)<.6,JSON.stringify({a,b}));
 const layout=async width=>{
  await call('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<600});
  await delay(450);
  assert.ok(!(await measure()).overflow);
 };
 const view=await evaluate(q(ballot)+'.innerText');
 assert.ok(view.includes('22:00')&&view.includes('00:30')&&view.includes('50 RON'),view);
 if(number===52){
  assert.ok(view.includes('Votează'),view);
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  for(const w of [430,1440,320]){
   await layout(w);
   if(w===320){
    // Scale text once, including RN Web's absolute font sizes. Avoid compounding
    // font size on nested spans or enlarging avatar shells.
    await evaluate("(()=>{const texts=[..."+q(ballot)+".querySelectorAll('strong,span,[dir=auto]')].filter(el=>el.childElementCount===0&&el.innerText?.trim());const sizes=texts.map(el=>parseFloat(getComputedStyle(el).fontSize));texts.forEach((el,i)=>{el.style.fontSize=sizes[i]*1.25+'px';el.style.lineHeight='1.22'})})()");
    await delay(400);
   }
   await capture(label+'ro-'+w);
   assert.ok(await evaluate(q(ballot)+'.scrollWidth<='+q(ballot)+'.clientWidth+1'));
  }
  return;
 }
 assert.ok(view.includes('Fri, 25 Dec')&&view.includes('Sat, 26 Dec')&&view.includes('BARTINI Rooftop'),view);
 const m=await shot('initial');
 for(const [field,expected] of Object.entries({x:17,w:356,h:154,head:352,dy:59,gap:10,diameter:29,bar:241}))near(m[field],expected);
 near(m.fills[0],180.75);near(m.fills[1],60.25);
 const circle='group-vote-circle-'+id(11);
 await tap(circle,true);await delay(300);
 assert.equal(await evaluate(posts+'.length'),0);
 await tap(circle);await tap(circle);
 await until(posts+'.length===1');
 const multi=await shot('multi');
 near(multi.fills[0],180.75);near(multi.fills[1],120.5);
 assert.equal(await evaluate(posts+'.length'),1);
 await tap('group-vote-track-'+id(11));await delay(580);
 assert.equal(await evaluate(posts+'.length'),2,'tap on the track');
 near((await measure()).fills[1],60.25);
 await tap('group-vote-voters-'+id(11));await delay(580);
 assert.equal(await evaluate(posts+'.length'),3,'tap on voters');
 near((await measure()).fills[1],120.5);
 await keypress(toggle(11),'Enter');await delay(580);
 assert.equal(await evaluate(posts+'.length'),4,'Enter on the vote control');
 assert.ok(await evaluate('document.activeElement==='+q(toggle(11))),'keep keyboard focus after a vote');
 near((await measure()).fills[1],60.25);
 await click('group-start-choice');await delay(280);
 assert.ok(await evaluate(q('group-confirm-choice')+'.matches(":disabled,[aria-disabled=true]")'));
 await tap('group-option-open-'+id(11));
 await until(q('group-confirm-choice')+'.innerText.includes("Lost Night")');
 const pick=await shot('decide',390,478);
 near(pick.fills[0],180.75);near(pick.fills[1],60.25);
 await click('group-cancel-choice');await delay(400);
 assert.equal(await evaluate(posts+'.length'),4);
 await layout(320);
 const narrow=await shot('narrow',320,391);
 near(narrow.w,286);near(narrow.h,144);
 await layout(390);
 // Two different choices are serialized against successive server revisions.
 await tap(circle);await tap('group-vote-circle-'+id(10));
 await delay(780);
 const changes=await evaluate(posts+'.slice(4)');
 assert.deepEqual(changes.map(b=>b.eventId),[id(11),id(10)]);
 assert.equal(changes[0].revision+1,changes[1].revision);
 near((await measure()).fills[0],120.5);
 near((await measure()).fills[1],120.5);
 await evaluate('window.__permanentGroups.rejectNext=true');
 await keypress(toggle(11),' ');await delay(600);
 assert.equal(await evaluate(posts+'.length'),7);
 near((await measure()).fills[1],120.5);
 assert.equal(await evaluate(posts+'.every(b=>b.action==="vote")'),true);
}

const failures=[];
withBrowser(async({base,call,evaluate,until,click,capture,errors,delay})=>{
 await call('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.protocol==="http:"){('+bootstrap+')();('+install.toString()+')('+chatCase.toString()+');}'});
 const next=process.env.GROUPS_NEXT_URL||'http://127.0.0.1:8084';
 assert.ok(['127.0.0.1','localhost'].includes(new URL(next).hostname));
 const cases=process.argv.slice(2).map(Number);
 for(const [client,origin] of [['next',next],['rn',base]]){
  for(const number of cases.length?cases:[...expected.map((_,i)=>i+1),43,44,45,46,47,48,49,50,51,52]){
   const scenario=number>=46?10:number===45?9:number;
   const [control,access,extra]=expected[scenario-1]??[],data=chatCase(number===43?3:number===44?7:scenario);
   const url=origin+'/groups/'+data.group.id+'?case=conversation&chatCase='+number+(number===52?'&lang=ro':'');
   const screenshot='chat-a-'+client+'-'+String(number).padStart(2,'0');
   try{
    if(number>=51)await call('Emulation.setTimezoneOverride',{timezoneId:'America/New_York'});
    await call('Page.navigate',{url});
    await until("location.href==="+JSON.stringify(url)+"&&document.querySelector('[data-testid=group-messages]')",40000);
    if(number===50){
     await until("document.querySelector('[data-testid=group-date-proposal]')",9000);
     assert.equal(await evaluate("document.querySelectorAll('[data-testid=group-date-proposal]').length"),1);
     await capture(screenshot+'-date');
     await click('group-date-proposal');
     await until("document.querySelector('[data-testid=group-event-picker]') || location.pathname.includes('/events/select')",7000);
     console.log('PASS',client,number);continue;
    }
    if(number>=46){
     const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
     const q=test=>"document.querySelector('[data-testid="+test+"]')";
     const count=()=>evaluate("document.querySelectorAll('[data-testid^=group-option-open-]').length");
     const pin='group-summary',toggle=i=>'group-preference-'+id(i)+'-toggle';
     const ballot='group-ballot-'+id(30);
     await until(q(ballot),12000);await delay(400);
     assert.equal(await count(),number===46?4:number===47?3:2);
     if(number>=51){
      try{
       await verifyChatVotes({number,client,call,capture,until,click,evaluate,delay,id,q,ballot,toggle});
      }finally{
       await call('Emulation.setTimezoneOverride',{timezoneId:''});
       await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
       await call('Emulation.setEmulatedMedia',{features:[]});
      }
      console.log('PASS',client,number);continue;
     }
     if(number===46){
      for(const [width,height] of [[320,680],[390,844],[430,926],[1024,740],[844,390],[390,844]]){
       await call('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
       await delay(350);
       if(width===320){
        await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'},{name:'prefers-reduced-motion',value:'reduce'}]});
        await evaluate("(()=>{const s=document.createElement('style');s.id='text-size';s.textContent='[data-testid=group-summary] :is(strong,span,[dir=auto]){font-size:19px!important}';document.head.appendChild(s)})()");
        await delay(350);
        assert.equal(await evaluate('getComputedStyle('+q('group-header-fade')+').backdropFilter'),'none');
       }
       const measure=()=>evaluate(`(()=>{
        const el=id=>document.querySelector('[data-testid='+id+']'),r=id=>el(id).getBoundingClientRect();
        const pin=el("group-summary"),p=pin.getBoundingClientRect();
        const geometry=[...pin.querySelectorAll("img,[role=img],strong,[dir=auto],svg:not(:has(defs))")].map(x=>{
          const {x:left,y,width,height}=x.getBoundingClientRect();return [left,y,width,height]});
        return {rect:[p.x,p.y,p.width,p.height],lower:r("group-dock-fade").top-r("${client==='rn'?'group-composer-surface':'group-composer-field'}").top,
         upper:p.top-r("group-header-fade").bottom,top:p.top,bottom:p.bottom,x:p.left+p.width/2,y:p.top+p.height/2,geometry,
         overflow:document.documentElement.scrollWidth>innerWidth+1};
       })()`);
       const before=await count();
       const start=await measure();
       assert.ok(!start.overflow&&Math.abs(start.lower)<1&&Math.abs(start.upper+1)<1,JSON.stringify(start));
       const mouse=(type,x=start.x)=>call('Input.dispatchMouseEvent',{type,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1,x,y:start.y});
       await mouse('mousePressed');await delay(520);await mouse('mouseMoved',start.x+3);
       await delay(155);
       const middle=await measure();
       assert.ok(start.geometry.length>=2);
       const [x,y,w,h]=start.rect,[left,top,newW,newH]=middle.rect;
       const sx=newW/w,sy=newH/h;
       if(width===320)assert.deepEqual(middle.geometry,start.geometry,'reduced motion stays still');
       else{
        assert.ok(sx===1&&sy===1&&x===left&&y===top,'light follows touch without resizing the pin '+JSON.stringify([client,sx,sy]));
        assert.equal(middle.geometry.length,start.geometry.length);
        const near=(a,b)=>assert.ok(Math.abs(a-b)<.35,'pin child detached '+JSON.stringify({a,b}));
        start.geometry.forEach(([cx,cy,cw,ch],i)=>{
         const [nx,ny,nw,nh]=middle.geometry[i];
         near(nx-left,(cx-x)*sx);near(ny-top,(cy-y)*sy);
         near(nw,cw*sx);near(nh,ch*sy);
        });
        if(width===390)await capture(screenshot+'-press');
       }
       await mouse('mouseMoved',start.x+44);await mouse('mouseReleased',start.x+44);await delay(420);
       assert.equal(await count(),before,'drag must not change the proposal list');
       assert.deepEqual((await measure()).geometry,start.geometry);
       if(width===320){
        await capture(screenshot+'-large');
        await evaluate("document.getElementById('text-size').remove()");
        await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'},{name:'prefers-reduced-motion',value:'no-preference'}]});
       }
       if(width===390)assert.equal(await evaluate('getComputedStyle('+q('group-header-fade')+').backdropFilter'),'blur(14px)');
       console.log('pin',client,width,height,'top gap',start.upper,'lower gap',start.lower,'scale',sx.toFixed(3),sy.toFixed(3),'attached');
      }
      await click(pin);
      await until(q(ballot)+'.getBoundingClientRect().top>='+q(pin)+'.getBoundingClientRect().bottom-1');
      await delay(560);await capture(screenshot+'-all');
      const distance=await evaluate(q(ballot)+'.getBoundingClientRect().top-'+q(pin)+'.getBoundingClientRect().bottom');
      assert.ok(distance>=-1&&distance<35,'distance to pin '+distance);
     }
     if(number===47){
      assert.ok(!await evaluate(q('group-start-choice')));
      await capture(screenshot+'-member');
     }else{
      const voting='window.__permanentGroups.group.outings[0]';
      const hasVote=i=>voting+'.options['+i+'].reactions.some(v=>v.userId.endsWith("01"))';
      await click(toggle(10));await until(hasVote(0));await delay(350);
      await click(toggle(11));await until(hasVote(1));await delay(350);
      assert.ok(await evaluate(hasVote(0)));
      await click(toggle(10));await until('!'+hasVote(0));await delay(350);
      assert.ok(await evaluate(hasVote(1)));
      await capture(screenshot+'-vote');
      await click('group-start-choice');await delay(250);
      assert.ok(await evaluate(q('group-confirm-choice')+'.matches(":disabled,[aria-disabled=true]")'));
      await click('group-cancel-choice');assert.ok(!await evaluate(voting+'.chosenEventId'));
      await click('group-start-choice');
      const choice=(client==='rn'?'group-choose-':'group-destination-')+id(11);
      await until(q(choice));
      await evaluate(q(choice)+'.scrollIntoView({block:"center",behavior:"instant"})');
      await delay(350);await click(choice);
      await until(q('group-confirm-choice')+'.innerText.includes("Lost Night")');
      await capture(screenshot+'-choose');
      await click('group-confirm-choice');
      await until(voting+'.chosenEventId==="'+id(11)+'"');
      await until("document.querySelector('[data-reference-state=chosen]')");
      assert.equal(await count(),0);
      assert.ok(await evaluate(voting+'.members.every(m=>m.attendance==="unanswered")'));
      await capture(screenshot+'-chosen');
      if(number===48){
       const detail=origin+'/groups/'+id(20)+'/outings/'+id(30)+'?case=conversation&chatCase=48';
       await call('Page.navigate',{url:detail});await until(q('group-outing')+'&&'+q(ballot));
       await delay(400);
       assert.equal(await count(),2);
       await click((client==='rn'?'group-choose-':'group-destination-')+id(10));
       await until(q('group-confirm-choice')+'.innerText.includes("ROOF TOP")');
       assert.ok(!await evaluate(q('group-destination-sheet')));
       await capture(screenshot+'-page');
       await click('group-confirm-choice');await until(voting+'.chosenEventId==="'+id(10)+'"');
      }
     }
     console.log('PASS',client,number);continue;
    }
    await until(number===2?"document.querySelector('[data-testid^=group-system-update]')":number===41?"document.body.innerText.includes('Event unavailable')":"document.querySelector('[data-reference-state]')",6000);
    if(number===37)await until("document.body.innerText.includes('Offline')",14000);
    await delay(110);
    if(number===43||number===44){
     await until("document.querySelectorAll('[data-testid=group-poster-date]').length===2");
     if(number===43)await until("document.querySelector('[data-testid=group-create-outing]')&&document.querySelector('[data-testid=group-cancelled-action]')");
     for(const width of [320,390,430]){
      await call('Emulation.setDeviceMetricsOverride',{width,height:844,mobile:true,deviceScaleFactor:1});
      await delay(400);
      const bounds=await evaluate(`Array.from(document.querySelectorAll('[data-reference-state]'),card=>{
       const {left,right,width}=card.firstElementChild.getBoundingClientRect();
       return [left,right,width].map(Math.round);
      })`);
      assert.deepEqual(bounds[0],bounds[1],'the poster must keep both edges across actions');
      assert.equal(bounds[0][0],16);
      assert.equal(bounds[0][2],Math.round(width*(width<356?.8:.79)));
      const positions=await evaluate(`Array.from(document.querySelectorAll('[data-reference-state]'),card=>{
       const column=card.querySelector('[data-testid=group-poster-date]');
       const [day,month]=column.children;
       const date=day.getBoundingClientRect();
       const label=month.getBoundingClientRect();
       const details=card.querySelector('[data-testid=group-poster-details]');
       const title=details.firstElementChild;
       const line=parseFloat(getComputedStyle(title).lineHeight);
       const poster=card.firstElementChild.getBoundingClientRect();
       return {gap:column.getBoundingClientRect().left-details.getBoundingClientRect().right,
        lines:Math.round(title.getBoundingClientRect().height/line),
        top:date.top-(title.getBoundingClientRect().bottom-line),
        bottom:label.bottom-details.getBoundingClientRect().bottom,
        fromBottom:poster.bottom-date.top,fromRight:poster.right-column.getBoundingClientRect().right,
        height:label.bottom-date.top,spacing:label.top-date.bottom,monthSize:parseFloat(getComputedStyle(month).fontSize)};
      })`);
      assert.equal(positions.length,2);
      for(const{gap,top,bottom,spacing,monthSize}of positions){
       assert.ok(gap>=10&&gap<=14,'the date sits to the right of the title');
       assert.ok(Math.abs(top)<=1&&Math.abs(bottom)<=3,'the date spans the last title line and venue');
       assert.ok(Math.abs(spacing)<=1&&monthSize>=18,'the month sits directly beneath the day at a readable size');
      }
      if(number===44){
       assert.deepEqual(positions.map(p=>p.lines).sort(),[1,2],'exercise both single-line and wrapped titles');
       for(const key of ['height','fromRight','fromBottom']){
        assert.ok(Math.abs(positions[0][key]-positions[1][key])<=1,'wrapping the title must not change date '+key);
       }
      }
      console.log('PASS',client,width,bounds,positions);
      await capture((number===43?'same-width-':'date-right-')+client+'-'+width);
     }
     continue;
    }
    const dom=await evaluate(`(()=>{
     const card=document.querySelector('[data-reference-state=shared]')??document.querySelector('[data-reference-state]');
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
    if(number===2)assert.match(dom.text,/moved the outing from [A-Za-z]+, \d{1,2} [A-Za-z]+(?: \d{4})? to [A-Za-z]+, \d{1,2} [A-Za-z]+/);
    assert.equal(dom.overflow,false);
    if(![3,35,36].includes(number))assert.equal(dom.privacy,!!access,dom.text);
    if(extra&&number!==2)assert.ok(dom.text.includes(extra),dom.text+' expected '+extra);
    if(number!==1)assert.ok(!dom.text.includes('Still coming?'));
    if([13,14].includes(number))assert.ok(!dom.selected);
    if(number===15||number===16)assert.ok(dom.selected?.endsWith(number===15?'yes':'no'));
    await capture(screenshot);
    if(number===9||number===45){
     assert.match(dom.text,/Add to ideas/);
     await click('group-create-outing');
     await until("window.__permanentGroups.messages[0].outingId && !document.querySelector('[data-testid=group-create-outing]')",6000);
     const requests=await evaluate("window.__permanentGroups.proposals");
     assert.equal(requests.length,number===9?2:1);
     assert.ok(requests.every(body=>body.sourceMessageId===data.message.id));
     await delay(400); // Let the poster layout transition finish before inspecting the result.
     if(number===9){
      assert.equal(await evaluate("document.querySelectorAll('[data-testid^=group-ballot-]').length"),1);
      assert.equal(await evaluate("document.querySelectorAll('[data-testid^=group-preference-][data-testid$=-toggle]').length"),2);
      assert.equal(await evaluate("document.querySelectorAll('[data-reference-state=comparing]').length"),0);
      assert.ok(await evaluate("document.body.innerText.includes('First idea QA')&&document.body.innerText.includes('Night QA')"));
     }else{
      assert.equal(await evaluate("document.querySelectorAll('[data-reference-state=comparing]').length"),2,'both shares should remain in the conversation');
      assert.equal(await evaluate("Array.from(document.querySelectorAll('[data-reference-state]')).filter(card=>card.querySelector('[data-testid*=preference-]')).length"),1);
     }
     await capture(screenshot+'-saved');
    }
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

