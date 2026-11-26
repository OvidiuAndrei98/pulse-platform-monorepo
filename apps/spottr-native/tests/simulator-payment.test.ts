import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('simulator payment adapter requires explicit opt-in, private API and server identity', () => {
  for (const [api, flag, enabled] of [
    ['http://127.0.0.1:8091/api/v1', '1', true],
    ['http://192.168.1.2:8091/api/v1', '1', true],
    ['https://api.spottr.ro/api/v1', '1', false],
    ['http://127.0.0.1:8091/api/v1', '', false],
  ] as const) {
    const script = `
      const assert=require('node:assert/strict');
      const m=require('./src/checkout/simulatorPayment.ts');
      const storage=require('./src/auth/storageKey.ts');
      assert.equal(storage.sessionStorageKey,${JSON.stringify(flag === '1' ? 'spottr-native.simulator.session.v1' : 'spottr-native.session.v1')});
      assert.equal(!!m.simulatorPaymentOrigin,${enabled});
      const id='00000000-0000-4000-8000-000000000001',sessionId='cs_test_sim_'+('a'.repeat(32));
      const row={orderId:id,sessionId,checkoutUrl:${JSON.stringify(new URL(api).origin)}+'/__simulation/payment/'+sessionId+'?cap='+('a'.repeat(64))};
      if(${enabled}){
        assert.equal(m.parseSimulatorCheckout(row).orderId,id);
        for(const url of ['https://checkout.stripe.com/bad','http://127.0.0.1:9999/__simulation/payment/'+sessionId,row.checkoutUrl.replace('cap=','token=')]) assert.throws(()=>m.parseSimulatorCheckout({...row,checkoutUrl:url}));
        (async()=>{
          global.fetch=async()=>({ok:true,json:async()=>({environment:'spottr-isolated-night-simulator-v1',paymentMode:'isolated-simulator'})});
          await m.verifySimulatorPaymentEnvironment();
          global.fetch=async()=>({ok:true,json:async()=>({environment:'production'})});
          await assert.rejects(m.verifySimulatorPaymentEnvironment());
        })().catch(e=>{console.error(e);process.exitCode=1});
      }else assert.throws(()=>m.parseSimulatorCheckout(row));
    `;
    const result = spawnSync(process.execPath, ['--require', 'tsx/cjs', '-e', script], { cwd: process.cwd(), env: { ...process.env, EXPO_PUBLIC_API_URL: api, EXPO_PUBLIC_SPOTTR_SIMULATOR: flag }, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
  }
});
