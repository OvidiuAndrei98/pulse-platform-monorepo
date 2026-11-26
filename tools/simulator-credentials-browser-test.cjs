// Console polling regression, using explicit HTTP fixtures. Never mutates a run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { withBrowser } = require('../apps/spottr-native/tests/browser-harness.cjs');
const web = path.join(__dirname, '../api/internal/simulator/web');
const config = { preset: 'interactive', people: 8, concurrency: 4, durationSeconds: 1800, capacity: 20, model: 'concurrent-actors', journeysPerMinute: 30, thinkMinMs: 500, thinkMaxMs: 1800, seed: 42017, incident: 'none' };
let commands=[];let current, credentialRequests = 0, heartbeats=0, failNext = false, hold = false;
const held = [];
const report = runId => ({runId, state:'PREPARED', config, operations:{}, checks:[], log:[], limits:[], startedActors:0, activeActors:0, peakActiveActors:0, httpRequests:0, unexpectedFailures:0, setupRequests:0, trafficRequests:0});
const credentials = runId => ({runId, available:true, operator:{email:runId+'@fixture.invalid'}, admin:{email:'admin@fixture.invalid'}, validators:[{name:'Gate 1',email:'gate@fixture.invalid'}], password:'FixtureOnly123!'});
const json = (res, value, status = 200) => {res.writeHead(status, {'Content-Type':'application/json'}); res.end(JSON.stringify(value));};
const server = http.createServer((req,res) => {
 if(req.url==='/control/heartbeat'&&req.method==='POST'){heartbeats++;return json(res,{ok:true});}
 if(req.url==='/control/command'&&req.method==='POST'){let b='';req.on('data',x=>b+=x);req.on('end',()=>{commands.push(JSON.parse(b).action);json(res,{ok:true})});return;}
 if(req.url==='/control/cleanup'&&req.method==='POST'){current=undefined;return json(res,{ok:true});}
 if(req.url==='/control/presets')return json(res,{total:{...config,preset:'total',organizers:3,people:64,durationSeconds:0},interactive:config,party:{...config,preset:'party'}});
 if(req.url==='/control/status')return json(res,{environment:'spottr-isolated-night-simulator-v1',apiURL:'http://127.0.0.1:8091/api/v1',...(current?{report:current}:{state:'IDLE'})});
 if(req.url==='/control/credentials'){
  credentialRequests++;
  if(failNext){failNext=false;res.writeHead(503);res.end('Temporary fixture error');return;}
  const value = current ? {...credentials(current.runId), ...(current.recovered?{available:false,password:''}:{})} : null;
  const reply=()=>value?json(res,value):json(res,{error:'Prepare first'},409);
  if(hold)held.push(reply);else reply();return;
 }
 if(req.method!=='GET'){res.writeHead(405);res.end();return;}
 const file={'/':'index.html','/app.js':'app.js','/style.css':'style.css'}[req.url];
 if(!file){res.writeHead(404);res.end();return;}
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8');
 res.end(fs.readFileSync(path.join(web,file)));
});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  await withBrowser(async({call,evaluate,until,capture,errors})=>{
   await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
   await call('Page.navigate',{url:'http://127.0.0.1:'+server.address().port});
   await until("document.querySelector('#state')?.textContent==='IDLE'");
   assert.equal(credentialRequests,0);
   assert.equal(await evaluate("document.querySelector('[name=people]').max"),'5000');
   for(const people of [1000,5000]){
    assert.equal(await evaluate("(()=>{const input=document.querySelector('[name=people]');input.value="+people+";return input.checkValidity()})()"),true);
   }
   assert.equal(await evaluate("(()=>{const input=document.querySelector('[name=people]');input.value=5001;return input.checkValidity()})()"),false);
   await evaluate('defaults()');
   current=report('first');
   // Simulates preparation in a different tab/CLI. Wait for the real poll.
   await until("document.querySelector('[data-role=participant] [data-field=email]')?.textContent==='first@fixture.invalid'",6500);
   assert.equal(credentialRequests,1);
   assert.equal(await evaluate("document.querySelector('[name=concurrency]').closest('label').hidden"),true);
   assert.equal(await evaluate("document.querySelector('[name=people]').max"),'8');
   assert.equal(await evaluate("document.querySelector('[name=durationSeconds]').value"),'1800');
   assert.equal(await evaluate("document.querySelector('#prepare').disabled"),true);
   assert.equal(await evaluate("document.querySelector('#start').disabled"),false);
   await evaluate('window.firstCredentialRow=document.querySelector("[data-role=participant]");refresh()');
   assert.equal(credentialRequests,1);
   assert.equal(await evaluate('window.firstCredentialRow===document.querySelector("[data-role=participant]")'),true);
   await capture('simulator-credentials-desktop');
   // An old response arriving after cleanup must not restore a previous account.
   hold=true;current=report('old');
   await evaluate('void(window.pendingRefresh=refresh())');
   await until("document.querySelector('#credentials').textContent.includes('login')");
   current=undefined;await evaluate('refresh()');
   hold=false;held.splice(0).forEach(reply=>reply());await evaluate('window.pendingRefresh');
   assert.equal(await evaluate('document.querySelectorAll("#credentials code").length'),0);
   // Failed reads retry on the next status poll rather than caching an empty card.
   current=report('retry');failNext=true;await evaluate('refresh().catch(()=>{})');
   assert.equal(await evaluate("document.querySelector('#credentials').textContent.includes('automat')"),true);
   await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelector('[data-role=participant] [data-field=email]').textContent"),'retry@fixture.invalid');
   current=report('recovered');current.recovered=true;await evaluate('refresh()');
   assert.equal(await evaluate('document.querySelectorAll("#credentials code").length'),0);
   assert.equal(await evaluate("document.querySelector('#credentials').textContent.includes('repornirea')"),true);
   current.state='ABORTED';await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelector('#run-recovery').hidden"),false);
   assert.equal(await evaluate("document.querySelector('#recovery-title').textContent"),'Test întrerupt');
   await evaluate("document.querySelector('#recovery-cleanup').click()");
   await until("document.querySelector('#state').textContent==='IDLE'");
   assert.equal(await evaluate("document.querySelector('[name=preset]').disabled"),false);
   current=report('new');await evaluate('refresh()');
   current.checks=[{name:'source',passed:true,detail:'Source retained'},{name:'source',passed:false,unverified:true,detail:'Not observed before propose'}];await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelectorAll('#checks .unverified').length"),1);
   assert.equal(await evaluate("document.querySelectorAll('#checks .fail').length"),0);
   current.checks.push({name:'source',passed:false,detail:'Actual identity change'});await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelectorAll('#checks .fail').length"),1);
   current=report('total');current.state='RUNNING';current.readyActors=1933;current.phase='authentication';current.config={...config,preset:'total',people:2000,organizers:3,durationSeconds:0};await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelector('#progress-title').textContent"),'Se autentifică participanții');
   assert.equal(await evaluate("document.querySelector('#waiting').textContent.includes('1933 / 2000')"),true);
   current.phase='setup';await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelector('#progress-title').textContent"),'Se pregătesc grupurile și evenimentele');
   const previousHeartbeats=heartbeats;await evaluate("window.dispatchEvent(new Event('focus'))");
   for(const deadline=Date.now()+1500;heartbeats<=previousHeartbeats&&Date.now()<deadline;)await new Promise(resolve=>setTimeout(resolve,25));
   assert.ok(heartbeats>previousHeartbeats);
   current.readyActors=64;current.phase='traffic';current.config={...config,preset:'total',people:64,organizers:3,durationSeconds:0};current.coverage={'organizer.events':{status:'PASS',completed:4,failed:0,detail:''},'device.ui':{status:'BLOCKED',completed:0,failed:0,detail:'Device test required'}};current.activity=[{at:new Date().toISOString(),actor:'Ana',action:'A propus o ieșire'}];await evaluate('refresh()');
   assert.equal(await evaluate("document.querySelector('#total-interaction').hidden"),false);
   assert.equal(await evaluate("document.querySelector('#stop').textContent"),'Oprește și verifică');
   assert.equal(await evaluate("document.querySelector('[name=organizers]').value"),'3');
   assert.equal(await evaluate("document.querySelectorAll('#coverage>div').length"),2);
   await evaluate("document.querySelector('[data-command=event]').click()");await until('!busy');assert.deepEqual(commands,['event']);
   await capture('simulator-total-desktop');
   await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
   assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true);
   await evaluate('document.querySelector("#credentials").scrollIntoView({block:"start"})');
   await capture('simulator-total-mobile');
   assert.deepEqual(errors,[]);
  });
  console.log('PASS: external preparation detected by polling; credentials stable, cleared on cleanup, stale response ignored, failed fetch retried, recovered password explained, interactive controls, desktop/mobile. HTTP fixtures only; no active simulator data changed.');
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
