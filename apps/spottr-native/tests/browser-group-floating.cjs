// Run against an isolated Expo Web export. The native keyboard controller is tested separately.
const assert=require('node:assert/strict');
const {withBrowser}=require('./browser-harness.cjs');
const {baseFixture,install,id}=require('../../pulse-app/scripts/groups-floating.browser.cjs');

function measure(id){
 const q=window.qaNode,viewport=q('group-messages');
 if(!viewport)return null;
 const rect=n=>{
  if(!n)return;
  const {left,right,top,bottom,width,height}=n.getBoundingClientRect();
  return {left,right,top,bottom,width,height};
 };
 const item=seq=>q('group-message-'+id(1000+seq));
 const card=seq=>rect(q('group-event-reference-'+id(1000+seq)));
 const sender=q('group-sender-'+id(1054));
 return {pane:rect(viewport),top:rect(q('group-chat-header')),bar:rect(q('group-chat-bar')),bottom:rect(q('group-composer-row')),
  fade:rect(q('group-header-fade')),barColor:getComputedStyle(q('group-chat-bar')).backgroundColor,
  pin:rect(q('group-summary')),sent:card(56),received:card(54),sender:rect(sender),
  time:rect(q('group-received-time-'+id(1054))),ownSender:!!q('group-sender-'+id(1056)),last:rect(item(62)),first:rect(item(1)),
  offset:viewport.scrollTop,max:viewport.scrollHeight-viewport.clientHeight,
  overflow:document.documentElement.scrollWidth>innerWidth+1||viewport.scrollWidth>viewport.clientWidth+1};
}
async function run(language){
 await withBrowser(async({base,call,evaluate,until,click,capture,errors,delay,input})=>{
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'no-preference'}]});
  const bootstrap=baseFixture.replace("preferredLanguage:'en'","preferredLanguage:'"+language+"'");
  const helpers='const idQA='+id.toString()+';('+install.toString()+')(idQA,"'+language+'");window.measure=()=>('+measure.toString()+')(idQA);';
  await call('Page.addScriptToEvaluateOnNewDocument',{source:'if(location.protocol==="http:"){('+bootstrap+')();'+helpers+'}'});
  const size=async(width,height)=>{await call('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});await delay(400)};
  const open=async mode=>{
   const url=base+'/groups/'+id(20)+'?case=conversation&mode='+mode;
   await call('Page.navigate',{url});
   await until('location.href==='+JSON.stringify(url)+'&&window.qaNode?.("group-chat-bar")',60000);
   await until(mode==='short'?'measure()?.first':'measure()?.last && measure()?.sent && measure()?.received',18000);
   await delay(500);
  };
  const scroll=async y=>{await evaluate('qaScroll('+y+')');await delay(420)};
  const read=()=>evaluate('measure()');
  const shot=async label=>{await delay(180);await capture('floating-rn-'+language+'-'+label)};
  const near=(a,b)=>assert.ok(Math.abs(a-b)<=1.05,a+' expected '+b);
  try{
   await size(390,844);await open('pending');
   for(const [w,h] of [[320,680],[390,844],[430,930],[820,1080],[1440,960]]){
    await size(w,h);await scroll(0);
    let s=await read();
    assert.ok(!s.overflow&&s.pin&&s.last.bottom<=s.bottom.top+1,JSON.stringify(s));
    assert.ok(s.pane.top<s.pin.top&&s.pane.bottom>s.bottom.top);
    near(s.fade.bottom,s.pin.top+1);assert.equal(s.barColor,'rgba(0, 0, 0, 0)');
    await shot('rest-'+w);
    await scroll(s.offset+s.top.bottom+12-s.sender.top);
    s=await read();
    const cardWidth=Math.min(348,Math.round(s.pane.width*(s.pane.width<356?.8:.79)));
    near(s.sent.width,cardWidth);near(s.received.width,cardWidth);
    near(s.received.left-s.pane.left,16);near(s.pane.right-s.sent.right,16);
    near(s.sender.left,s.received.left);near(s.sender.height,26);
    near(s.received.top-s.sender.bottom,7);
    assert.ok(!s.ownSender&&s.time.top>=s.received.bottom);
    await shot('both-'+w);
    await scroll(s.offset-118);
    const after=await read();
    near(after.pin.top,s.pin.top);
    assert.ok(after.received.top<after.pin.bottom);
    assert.ok(await evaluate('(()=>{const b=measure().bar,p=measure().pin;return [[b,"group-chat-bar"],[p,"group-summary"]].every(([r,key])=>qaNode(key).contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2)))})()'));
    await shot('scroll-'+w);
    for (const [edge,blur] of [['group-header-fade','blur(14px)'],['group-dock-fade','blur(11px)']]) {
     assert.deepEqual(await evaluate('(()=>{const s=getComputedStyle(qaNode("'+edge+'"));return [s.backdropFilter,s.opacity]})()'),[blur,'1']);
    }
    console.log(language,w,'card',cardWidth,'header',s.top.height,'dock',s.bottom.height);
   }
   await size(390,844);await scroll(0);
   await input('group-composer','One\nTwo\nThree\nFour');await delay(450);await size(390,540);
   const compact=await read();
   assert.ok(compact.last.bottom<=compact.bottom.top+1,JSON.stringify(compact));await shot('multiline');
   await size(390,844);
   for(const key of ['group-add','group-menu']){
    await click(key);await until('qaNode("'+key+'-dismiss")',12000);await shot(key);await click(key+'-dismiss');await delay(220);
   }
   await open('short');
   const short=await read();
   assert.ok(!short.pin&&short.max<=1&&short.first.bottom<=short.bottom.top+1);await shot('short');
   assert.deepEqual(errors,[]);
   await call('Page.navigate',{url:'about:blank'});
   await delay(350);
  }catch(error){
   console.error(await evaluate('JSON.stringify([window.measure?.(),document.body.innerText.slice(0,200)])'),errors.slice(0,2));
   await shot('error');throw error;
  }
 });
}
(async()=>{for(const lang of process.argv[2]?[process.argv[2]]:['ro','en'])await run(lang)})().catch(err=>{console.error(err);process.exitCode=1});

