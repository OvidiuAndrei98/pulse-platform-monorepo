const assert = require('node:assert/strict');

module.exports = async function verifyMarkerHandoff({ call, evaluate, until, delay, normal }) {
  const center = { latitude: 44.4323, longitude: 26.1063 };
  const events = ['held-a', 'held-b'].map(id => normal(id, center.latitude, center.longitude));
  const block = () => evaluate('setMap({zoom:15.5,reducedMotion:true})');
  const clear = () => evaluate('setMap({zoom:18.5,reducedMotion:false})');
  // Let MapLibre finish the inertia of the preceding, unrelated touch gesture.
  await delay(500);
  await evaluate('setMap(' + JSON.stringify({ events, center, zoom: 18.5, selected: 'held-b', obstacles: [], reducedMotion: true }) + ')');
  await until('pin("held-a") && pin("held-b") && Math.abs(Number(document.querySelector("#map").dataset.zoom)-18.5)<.01');
  await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const point = await evaluate(`(() => {
    const r=pin('held-a').getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  })()`);
  await evaluate('messages.length=0');
  await call('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[{id:1,...point}]});
  await block();
  await until('!!disk(2) && !pin("held-a")');
  await delay(240);
  await call('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  await until('messages.some(m=>m.type==="group")');
  await delay(160);
  const actions = await evaluate('messages.filter(m=>m.type==="select"||m.type==="group")');
  assert.equal(actions.length,1,'One tap fires one action across the ownership transfer');
  assert.equal(actions[0].frontId,'held-a','The pin held at touch start opens its own card after it retires');
  assert.deepEqual(actions[0].ids.sort(),['held-a','held-b']);

  await call('Emulation.setTouchEmulationEnabled', { enabled: false });
  await call('Input.dispatchKeyEvent', {type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await call('Input.dispatchKeyEvent', {type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  await evaluate('disk(2).focus()');
  assert.ok(await evaluate('disk(2).matches(":focus-visible")'));
  await clear();
  await until('pin("held-b") && document.activeElement===pin("held-b")');
  await block();
  await until('disk(2) && document.activeElement===disk(2)');
  assert.equal(await evaluate('!!document.querySelector("button[aria-hidden=true]:focus")'),false);
  await clear();
};

