import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { createOfflineScanner, serialLock } from '../src/scanner/offline';
import { admitTicket } from '../src/scanner/admission';
import type { Snapshot } from '../src/scanner/data';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
async function prepare() {
  const account = randomUUID(), edition = randomUUID();
  const start = '2026-10-10T18:00:00Z', end = '2026-10-10T22:00:00Z';
  const event = {id:edition,title:'After Dark',status:'published',locationName:'Club',canManage:true,startTime:start,endTime:end};
  const values = new Map<string,string>();
  const key = 'spottr-native:scanner:v1:' + account + ':' + edition;
  const clock = { now: Date.parse(start), full: false };
  const storage = {
    async getItem(k:string) { return values.get(k) ?? null; },
    async getAllKeys() { return [...values.keys()]; },
    async setItem(k:string, v:string) {
      if (clock.full && k===key) throw Error('DISK_FULL');
      values.set(k,v);
    },
    async removeItem(k:string) {values.delete(k);},
  };
  const lock=serialLock();
  const reopen=()=>createOfflineScanner(storage,randomUUID,()=>clock.now,lock,async v=>digest(v));
  const store=reopen(), tokens=Array.from({length:65},()=>digest(randomUUID()));
  const pack:Snapshot={
    formatVersion:3, deviceId:await store.deviceId(), snapshotId:randomUUID(),
    eventId:edition, eventTitle:event.title,generatedAt:'2026-10-10T15:00:00Z',expiresAt:end,
    ticketCount:tokens.length, tickets:tokens.map(token=>({ticketId:randomUUID(),
      ticketType:'General',kind:'ticket',validationHash:digest(token),windows:[{startsAt:start,endsAt:end}]})),
  };
  await store.save(account,pack,event);
  return {store,reopen,account,edition,event,tokens,pack,clock,values,key};
}

test('atomic page rollover, cross-context contention, restart, sync and corruption', async () => {
  const {store,reopen,account,edition,tokens,clock,values,key}=await prepare();
  const second=reopen();
  const race=await Promise.all([store,second].map(s=>s.scan(account,edition,tokens[0]!)));
  assert.deepEqual(race.map(r=>r.status).sort(), ['accepted','duplicate']);
  for (const token of tokens.slice(1,31)) assert.equal((await store.scan(account,edition,token)).status,'accepted');
  clock.full=true;
  await assert.rejects(store.scan(account,edition,tokens[31]!),/DISK_FULL/);
  clock.full=false;
  assert.equal(await reopen().pendingCount(account),31);
  for (const token of tokens.slice(31)) assert.equal((await store.scan(account,edition,token)).status,'accepted');
  assert.equal(await second.pendingCount(account),65);
  assert.equal(JSON.stringify([...values.values()]).includes(tokens[0]!),false);
  assert.equal(await second.remove(account,edition),false);
  await store.sync(account,edition,async batch=>({results:batch.scans.map(({clientScanId},i)=>({
    clientScanId,status:i===33?'already_validated' as const:'accepted' as const,
  }))}));
  const restored=await reopen().state(account,edition);
  assert.equal(restored.scans[33]?.status,'conflict');
  assert.equal(await second.pendingCount(account),0);
  const page=JSON.parse(values.get(key)!).pages[0];
  values.delete(key+':page:'+page);
  await assert.rejects(reopen().scan(account,edition,tokens[1]!),/CORRUPT/);
});

test('lost manual response blocks offline QR across restart and reuses the issued operation ID', async () => {
  const {store,reopen,account,edition,event,tokens,pack,values}=await prepare();
  const code='2ABC6754GYTR', first=randomUUID();
  const options={store,userId:account,eventId:edition,hash:code,offline:false,
    sync:async()=>[], validate:async()=>{throw Error('wrong route');}};
  await assert.rejects(admitTicket({...options,attemptId:first,validateManual:async()=>{throw Error('TIMEOUT');}}));
  assert.equal(JSON.stringify([...values.values()]).includes(code),false);
  const fresh=reopen();
  assert.equal((await fresh.scan(account,edition,tokens[0]!)).status,'uncertain');
  await admitTicket({...options,store:fresh,attemptId:randomUUID(),validateManual:async(_,operation)=>{
    assert.equal(operation,first);
    return {status:'valid',ticketId:pack.tickets[0]!.ticketId,ticketType:'General',
      eventTitle:event.title,validatedAt:event.startTime,replayed:true};
  }});
  assert.equal((await reopen().scan(account,edition,tokens[0]!)).status,'duplicate');
  assert.equal((await reopen().scan(account,edition,tokens[1]!)).status,'accepted');
});
