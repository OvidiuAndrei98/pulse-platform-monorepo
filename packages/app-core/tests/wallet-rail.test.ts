import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nearestWalletCard, readWalletRailSelection, rememberWalletRailSelection, walletRailGeometry} from '../src/tickets/walletRail';

test('empty and single event rails do not have horizontal travel', () => {
  assert.deepEqual(walletRailGeometry(390,20,0).offsets,[]);
  const single=walletRailGeometry(390,20,1);
  assert.equal(single.cardWidth,350);
  assert.equal(single.maxOffset,0);
  assert.deepEqual(single.offsets,[0]);
});

test('real snap points align to content at the ends and center interior cards', () => {
  for (const width of [320,390,430,700]) for (const count of [2,3,8]) {
    const gutter=20,gap=12,peek=14;
    const {cardWidth,stride,maxOffset,offsets}=walletRailGeometry(width,gutter,count,gap,peek);
    assert.equal(offsets.length,count);
    assert.equal(offsets[0],0);
    assert.equal(offsets[count-1],maxOffset);
    assert.equal(gutter+(count-1)*stride-maxOffset+cardWidth,width-gutter);
    for (let index=0;index<count;index++) {
      const offset=offsets[index]!;
      assert.equal(nearestWalletCard(offset,offsets),index);
      if (index>0&&index<count-1) {
        const left=gutter+index*stride-offset;
        assert.equal(left+cardWidth/2,width/2);
        assert.equal(left-gap,peek);
        assert.equal(width-(left+cardWidth+gap),peek);
      }
    }
  }
});

test('nearest selection uses real offsets instead of a uniform stride', () => {
  const {offsets,stride}=walletRailGeometry(390,20,3);
  assert.deepEqual(offsets,[0,344,688]);
  assert.equal(stride,350);
  assert.equal(nearestWalletCard(173,offsets),1);
  assert.equal(nearestWalletCard(520,offsets),2);
  assert.equal(nearestWalletCard(-10,offsets),0);
  assert.equal(nearestWalletCard(999,offsets),2);
});

test('remembered rails store event identities per account, not offsets', () => {
  const session=new Map([['spottr.wallet.profile-event.v1:wallet-reload','event-3']]);
  const storage={getItem:(key:string)=>session.get(key)??null,setItem:(key:string,value:string)=>{session.set(key,value);}};
  assert.equal(readWalletRailSelection('wallet-reload',storage),'event-3');
  assert.equal(readWalletRailSelection('another-wallet',storage),undefined);
  rememberWalletRailSelection('wallet-reload','event-9',storage);
  assert.equal(session.get('spottr.wallet.profile-event.v1:wallet-reload'),'event-9');
  assert.equal(readWalletRailSelection('wallet-reload',storage),'event-9');
});
