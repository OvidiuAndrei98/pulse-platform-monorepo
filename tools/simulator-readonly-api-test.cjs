// Verifies a separately built simulator against existing fixture data, read-only.
// Does not replace the user's API, prepare/clean fixtures, or start bot traffic.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const net=require('node:net');
const path=require('node:path');
const {spawn}=require('node:child_process');
const apiDir=path.resolve(__dirname,'../api');
const stateDir=path.join(apiDir,'.tmp/night-simulator');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function read(base,route,token){const r=await fetch(base+route,{headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(4000)});assert.equal(r.status,200,'HTTP '+r.status+' for '+route);return r.json();}
(async()=>{
 const main=JSON.parse(fs.readFileSync(path.join(stateDir,'session.json'),'utf8'));
 assert.equal(new URL(main.controlURL).hostname,'127.0.0.1');
 const before=await read(main.controlURL,'/control/status',main.token);
 assert.ok(before.manifest?.eventId&&before.manifest?.organizer?.id,'Prepare a local fixture first');
 const oldCredentials=await read(main.controlURL,'/control/credentials',main.token);
 const reservations=[net.createServer(),net.createServer()];
 for(const s of reservations)await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
 const [apiPort,controlPort]=reservations.map(s=>s.address().port);
 assert.ok(apiPort>=8084&&controlPort>=8084);
 await Promise.all(reservations.map(s=>new Promise(resolve=>s.close(resolve))));
 const qaDir=path.join(stateDir,'qa-console','read-only-'+Date.now());fs.mkdirSync(qaDir,{recursive:true});
 const executable=path.join(stateDir,'qa-console/simulator-qa.exe');assert.ok(fs.existsSync(executable),'Build the QA executable first');
 const env={...process.env};for(const key of ['STRIPE_SECRET_KEY','STRIPE_PUBLISHABLE_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_CONNECT_WEBHOOK_SECRET','AWS_EXECUTION_ENV'])delete env[key];
 const child=spawn(executable,['serve','--api-listen','127.0.0.1:'+apiPort,'--api-public-url','http://127.0.0.1:'+apiPort,'--control-listen','127.0.0.1:'+controlPort,'--state-dir',qaDir],{cwd:apiDir,env,windowsHide:true,stdio:'ignore'});
 const closed=new Promise(resolve=>child.once('exit',resolve));
 try{
  const api='http://127.0.0.1:'+apiPort;
  let ready=false;
  for(let i=0;i<100&&!ready;i++){
   if(child.exitCode!==null)throw Error('QA simulator exited during startup');
   try{const r=await fetch(api+'/__simulation/identity',{signal:AbortSignal.timeout(500)});ready=r.ok;}catch{}
   if(!ready)await sleep(100);
  }
  assert.ok(ready,'QA API startup timeout');
  const updates=await read(api,'/api/v1/events/'+before.manifest.eventId+'/updates');
  const organizer=await read(api,'/api/v1/organizers/'+before.manifest.organizer.id+'/updates');
  assert.deepEqual(updates,[]);assert.deepEqual(organizer,[]);
  const qa=JSON.parse(fs.readFileSync(path.join(qaDir,'session.json'),'utf8'));
  const recovered=await read(qa.controlURL,'/control/credentials',qa.token);
  assert.equal(recovered.runId,before.manifest.runId);assert.equal(recovered.available,false);assert.equal(recovered.password,'');
  const after=await read(main.controlURL,'/control/credentials',main.token);
  assert.equal(after.operator.id,oldCredentials.operator.id);assert.equal(after.password,oldCredentials.password);
  console.log('PASS: real event and organizer update routes return HTTP 200 with the empty fixture list; recovered credentials report unavailable explicitly; the original account/password remain unchanged. Separate local API; no fixtures modified.');
 }finally{child.kill();await closed;}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
