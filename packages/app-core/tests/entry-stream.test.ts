import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subscribeEntryTotals } from '../src/tickets/entryStream';

test('one connection per scope, stale frames ignored, reconnect resets cursor and releases on blur', async () => {
  let calls=0, signal:AbortSignal|undefined;
  const received:number[]=[], other:number[]=[];
  const config={
    key:'operator:event', fallback:()=>assert.fail('unexpected fallback'),
    connect:async (current:AbortSignal)=>{
      signal=current;
      const visits=++calls===1?[[1,1],[4,4],[4,4],[2,2]]:[[1,5]];
      return new Response(new ReadableStream({
        start(controller){
          const text=visits.map(([version,totalScanned])=>'data: '+JSON.stringify({version,totalScanned,totalTickets:8})+'\n\n').join('');
          controller.enqueue(new TextEncoder().encode(text.slice(0,6)));
          controller.enqueue(new TextEncoder().encode(text.slice(6)));
          if (calls===1) controller.close();
          else current.addEventListener('abort',()=>controller.close());
        },
      }));
    },
  };
  const stop=subscribeEntryTotals({...config,onTotals:value=>received.push(value.totalScanned)});
  const release=subscribeEntryTotals({...config,onTotals:value=>other.push(value.totalScanned)});
  try {
    for(let i=0;i<100 && received.length<3;i++) await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(calls,2);
    assert.deepEqual(received,[1,4,5]);
    assert.deepEqual(other,received);
    release();
    assert.equal(signal?.aborted,false);
  } finally { stop(); release(); }
  assert.equal(signal?.aborted,true);
});
