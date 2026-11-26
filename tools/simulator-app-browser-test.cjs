// Application UI against the isolated API. No fetch interception or fake state.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {withBrowser}=require('../apps/spottr-native/tests/browser-harness.cjs');
const mode=process.argv[2]||'native',base=mode==='native'?'http://localhost:8083':'http://localhost:8094';
const session=JSON.parse(fs.readFileSync(path.join(__dirname,'../api/.tmp/night-simulator/session.json')));
(async()=>{
 const creds=await(await fetch(session.controlURL+'/control/credentials',{headers:{Authorization:'Bearer '+session.token}})).json();
 if(!creds.operator||!creds.password)throw Error('Prepare a fresh simulator fixture first');
 await withBrowser(async({call,evaluate,until,click,input,capture,errors})=>{
  await call('Page.navigate',{url:base});await until("/sim [a-f0-9]+ - party/i.test(document.body.innerText)",120000);
  await call('Page.navigate',{url:base+'/login'});
  if(mode==='native'){
   await until("document.querySelector('[data-testid=auth-email-choice]')",60000);await click('auth-email-choice');
   await input('auth-email',creds.operator.email);await input('auth-password',creds.password);await click('auth-submit');
   await until("!document.querySelector('[data-testid=auth-screen]')",30000);
  }else{
   await until("document.querySelector('input[type=email]')",60000);
   await until("Boolean(document.querySelector('input[type=email]')._valueTracker)",30000);
   await evaluate("[...document.querySelectorAll('button')].find(el=>/email/i.test(el.textContent))?.click()");
   await until("document.querySelector('input[type=email]').getBoundingClientRect().width>0",15000);
   for(const[type,value]of [['email',creds.operator.email],['password',creds.password]]){
    await evaluate(`{const el=document.querySelector('input[type=${type}]');el.focus();el.select()}`);await call('Input.insertText',{text:value});
   }
   await evaluate("document.querySelector('form').requestSubmit()");await until("!location.pathname.startsWith('/login')",30000);
  }
  await call('Page.navigate',{url:base+'/groups'});await until("document.body.innerText.length>30&&!document.querySelector('[data-testid=auth-screen]')",60000);
  await capture('simulator-'+mode+'-groups');
  const body=await evaluate('document.body.innerText');assert.ok(!/could not be loaded|couldn't load|administrator access required/i.test(body));
  assert.deepEqual(errors,[]);
  console.log(mode+': real fixture events, login form and groups route passed.');
 });
})().catch(error=>{console.error(error);process.exitCode=1});
