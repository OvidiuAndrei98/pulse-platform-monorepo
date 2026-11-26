import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { privateSimulatorOrigin, resolveSimulatorPreview, rewriteSimulatorMedia } from '../src/simulatorPreviewModel';

test('simulator-owned images use the verified bridge; foreign URLs stay unchanged',()=>{
 const preview=resolveSimulatorPreview('1',key,'http://127.0.0.1:8091/api/v1','preview.exp.direct')!;
 const media=preview.upstreamOrigin+'/api/v1/media/events/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/'+'f'.repeat(32)+'.png';
 assert.deepEqual(rewriteSimulatorMedia({items:[{bannerUrl:media},'https://foreign.invalid/a.png']},preview),{items:[{bannerUrl:preview.baseURL+new URL(media).pathname},'https://foreign.invalid/a.png']});
 assert.equal(rewriteSimulatorMedia(media,undefined),media);
 assert.equal(rewriteSimulatorMedia(media+'?private=yes',preview),media+'?private=yes');
});
const { createSimulatorPreviewProxy } = createRequire(import.meta.url)('../scripts/simulator-preview-proxy.cjs');
const key = 'a'.repeat(64);
async function listen(server: http.Server) { await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); return 'http://127.0.0.1:' + (server.address() as {port:number}).port; }
async function close(server: http.Server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }

test('simulator devices use the Expo LAN or HTTPS tunnel host without changing normal API configuration', () => {
  const upstream = 'http://127.0.0.1:8091/api/v1';
  assert.equal(resolveSimulatorPreview('1',key,upstream,'192.168.1.7:8084')?.apiURL, `http://192.168.1.7:8084/__spottr_simulator/${key}/api/v1`);
  assert.equal(resolveSimulatorPreview('1',key,upstream,'spottr-test.exp.direct')?.apiURL, `https://spottr-test.exp.direct/__spottr_simulator/${key}/api/v1`);
  for (const [flag,cap,api,host] of [['',key,upstream,'test.exp.direct'],['1','bad',upstream,'test.exp.direct'],['1',key,'https://api.spottr.ro/api/v1','test.exp.direct'],['1',key,upstream,'evil.test'],['1',key,upstream,'name@evil.exp.direct'],['1',key,upstream,'test.exp.direct/path']]) assert.equal(resolveSimulatorPreview(flag,cap,api!,host),undefined);
  assert.equal(privateSimulatorOrigin('http://10.999.1.1'),undefined);
});

test('preview bridge carries authenticated API, identity and simulated payment through one connection; excludes console and arbitrary targets', async () => {
  const seen: {path:string;auth?:string;cookie?:string;transport?:string;body:string}[]=[];
  const upstream=http.createServer((req,res)=>{let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
    if(req.url==='/__simulation/identity'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({testOnly:true,environment:'spottr-isolated-night-simulator-v1',paymentMode:'isolated-simulator'}));return}
    seen.push({path:req.url!,auth:req.headers.authorization,cookie:req.headers.cookie,transport:req.headers['x-simulator-transport'] as string|undefined,body});
    res.setHeader('Content-Type',req.url?.startsWith('/__simulation/payment/')?'text/html':'application/json');res.end(req.url?.startsWith('/__simulation/payment/')?'<p>Simulated payment only</p>':JSON.stringify({ok:true}));
  })});
  const target=await listen(upstream);const proxy=createSimulatorPreviewProxy(target+'/api/v1',key);const preview=http.createServer((req,res)=>proxy(req,res,()=>{res.writeHead(404);res.end()}));const origin=await listen(preview),base=origin+'/__spottr_simulator/'+key;
  try{
    assert.equal((await fetch(origin+'/__spottr_simulator/'+'b'.repeat(64)+'/api/v1/events')).status,404);
    assert.equal((await fetch(base+'/control/status')).status,403);
    assert.equal((await fetch(base+'/api/v1/%2fcontrol')).status,403);
    const auth='Bearer test-fixture-only';const login=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{Authorization:auth,'Content-Type':'application/json',Cookie:'private=value','X-Simulator-Transport':'never-forward',Origin:'https://preview.exp.direct'},body:'{"email":"fixture@example.invalid"}'});assert.equal(login.status,200);
    assert.deepEqual(seen[0],{path:'/api/v1/auth/login',auth,cookie:undefined,transport:undefined,body:'{"email":"fixture@example.invalid"}'});
    assert.equal((await fetch(base+'/__simulation/identity')).status,200);
    const payment=await fetch(base+'/__simulation/payment/cs_test_sim_'+'c'.repeat(32)+'?cap='+'d'.repeat(64),{method:'POST',body:'confirm=1'});assert.equal(payment.status,200);assert.match(seen[1]!.path,/native=1/);assert.equal(seen[1]!.body,'confirm=1');
    assert.equal(seen.length,2);
  }finally{await close(preview);await close(upstream)}
});

test('bridge refuses public upstreams and an API that lacks the simulator identity', async () => {
  assert.throws(()=>createSimulatorPreviewProxy('https://api.spottr.ro/api/v1',key));
  assert.throws(()=>createSimulatorPreviewProxy('http://127.0.0.1:8091/control',key));
  const upstream=http.createServer((_req,res)=>{res.setHeader('Content-Type','application/json');res.end('{"environment":"production"}')});const target=await listen(upstream);const proxy=createSimulatorPreviewProxy(target+'/api/v1',key);const preview=http.createServer((req,res)=>proxy(req,res,()=>res.end()));const origin=await listen(preview);
  try{assert.equal((await fetch(origin+'/__spottr_simulator/'+key+'/api/v1/events')).status,503)}finally{await close(preview);await close(upstream)}
});
