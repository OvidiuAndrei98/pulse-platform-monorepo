import assert from 'node:assert/strict';
import test from 'node:test';
import { createCheckoutPresentationStore } from '../src/checkout/presentation';

test('seen without dismissal is durable across three new processes; other orders/accounts/environments remain independent', async () => {
  const disk=new Map<string,string>();
  const storage={getItem:async(key:string)=>disk.get(key)??null,setItem:async(key:string,value:string)=>{disk.set(key,value);}};
  const first=createCheckoutPresentationStore(storage,'api-A');
  assert.equal(await first.read('account-A','order-1'),null);
  await first.mark('account-A','order-1','seen');
  for(let restart=0;restart<3;restart++){
    const process=createCheckoutPresentationStore(storage,'api-A');
    assert.equal(await process.read('account-A','order-1'),'seen');
    assert.equal(await process.read('account-A','order-2'),null);
    assert.equal(await process.read('account-B','order-1'),null);
    assert.equal(await createCheckoutPresentationStore(storage,'api-B').read('account-A','order-1'),null);
  }
  assert.deepEqual([...disk.values()],['seen']);
});

test('deferred presentation is distinct from payment state and survives restart',async()=>{
  const disk=new Map<string,string>(),storage={getItem:async(k:string)=>disk.get(k)??null,setItem:async(k:string,v:string)=>{disk.set(k,v);}};
  await createCheckoutPresentationStore(storage,'api').mark('account','order','deferred');
  assert.equal(await createCheckoutPresentationStore(storage,'api').read('account','order'),'deferred');
});

test('slow hydration cannot overwrite a visibility marker and failed writes stay retryable',async()=>{
  let release!:(value:string|null)=>void,writes=0;
  const store=createCheckoutPresentationStore({getItem:()=>new Promise(resolve=>{release=resolve;}),setItem:async()=>{if(++writes===1)throw Error('locked');}},'api');
  const hydration=store.read('account','order');
  await assert.rejects(store.mark('account','order','seen'));
  release(null);assert.equal(await hydration,'seen');
  assert.equal(await store.read('account','order'),'seen');
  await store.mark('account','order','seen');assert.equal(writes,2);
});
