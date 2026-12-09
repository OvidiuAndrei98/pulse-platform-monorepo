const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function verifyShadowTransition({ next, call, evaluate, until, capture, delay,
  first, second, selector, drag, pressToggle, waitOpen, waitClosed, stateGeometry, errors, toggle, collapseFromKeyboard }) {
  const prefix = (next ? 'next' : 'expo') + '-map-shadow-' + (process.env.MAP_SHADOW_BASELINE === '1' ? 'before' : 'after') + (process.env.MAP_SHADOW_IPHONE === '1' ? '-iphone' : '');
  const original = await stateGeometry(first);
  const firstImage = `${selector(first.replace('map-event-card-', 'map-card-content-'))}.querySelector('img')`;
  await until(`${firstImage}?.complete && ${firstImage}.naturalWidth > 0`);
  await evaluate(`${firstImage}.decode()`);
  await capture(prefix + '-initial-open');
  const read = `(${function readShadow() {
    const test = name => document.querySelector(`[data-testid="${name}"]`);
    const material = test('map-carousel-material');
    const frame = material.parentElement;
    // The fallback captures the actual unconditional wrapper shadow before the fix.
    const shadow = test('map-carousel-shadow') || frame;
    const artwork = document.querySelector('[data-testid^="map-card-content-"]');
    const mask = artwork.parentElement;
    const style = getComputedStyle(shadow), a = getComputedStyle(artwork), m = getComputedStyle(material);
    const bounds = frame.getBoundingClientRect(), cut = mask.getBoundingClientRect();
    return { alpha: Number(style.opacity), artwork: Number(a.opacity), shadow: style.boxShadow, background: style.backgroundColor,
      h: bounds.height, w: bounds.width, y: bounds.bottom, x: bounds.x, radius: m.borderRadius,
      maskH: cut.height, maskW: cut.width, frameShadow: getComputedStyle(frame).boxShadow,
      frameOpacity: getComputedStyle(frame).opacity, materialOpacity: m.opacity,
      materialBorder: m.borderTopWidth, materialBackground: m.backgroundImage, blur: m.backdropFilter,
      rimOpacity: Number(getComputedStyle(mask.lastElementChild).opacity),
      neighbors: [...document.querySelectorAll('[data-testid^="map-card-shadow-"]')].map(e => Number(getComputedStyle(e).opacity)),
      closed: test('map-carousel-toggle').getAttribute('aria-expanded') === 'false' };
  }.toString()})()`;
  const verify = (frames, label) => {
    assert.ok(frames.length > 0, label + ': no frames');
    for (const f of frames) {
      assert.ok(f.alpha >= 0 && f.alpha <= 1, label + ': alpha outside 0..1');
      assert.equal(f.frameShadow, 'none', label + ': material wrapper must not cast a second shadow');
      assert.equal(f.frameOpacity, '1', label + ': material must not fade with the shadow');
      assert.equal(f.materialOpacity, '1', label + ': glass must retain its own opacity');
      assert.equal(f.background, 'rgba(0, 0, 0, 0)', label + ': shadow cannot fill the glass with black');
      // The CSS optimizer may serialize alpha as an 8-bit hex channel.
      const shadowAlpha = Number(f.shadow.match(/rgba\(0, 0, 0, ([\d.]+)\)/)?.[1]);
      assert.ok(Math.abs(shadowAlpha - .288) <= 1/255, label + ': expanded shadow strength must stay 28.8%');
      if (f.artwork <= .1) assert.equal(f.alpha, 0, label + ': shadow visible on transparent glass');
      if (f.artwork >= .9) assert.ok(f.alpha > .999, label + ': full shadow missing from solid surface');
      if (f.artwork > .2 && f.artwork < .8) assert.ok(f.alpha > 0 && f.alpha < 1, label + ': intermediate shadow must be gradual');
      const t = Math.max(0, Math.min(1, (f.artwork - .1) / .8));
      assert.ok(Math.abs(f.alpha - t*t*(3-2*t)) < .001, label + ': shadow and surface updated in different frames');
      assert.ok(Math.abs(f.maskW - f.w) < .1 && Math.abs(f.maskH - f.h) < .1, label + ': shadow and mask bounds diverge');
    }
  };
  const record = (start, followup = '') => evaluate(`new Promise(resolve => {
    const frames = []; let reversed = false, cycles = 0; const started = performance.now();
    ${start};
    function tick() {
      const f = ${read}; frames.push(f); ${followup};
      if(performance.now()-started < 900) requestAnimationFrame(tick); else resolve({frames,reversed,cycles});
    }
    requestAnimationFrame(tick);
  })`);
  const pixels = {};
  const probePixels = async label => {
    await evaluate(`(() => {
      const test=n=>document.querySelector('[data-testid="'+n+'"]'),map=test('event-map'),host=map.parentElement;
      const nav=document.querySelector('[data-bottom-nav-glass]')||test('tab-bar');
      const frame=test('map-carousel-material').parentElement.getBoundingClientRect();
      const shadows=[test('map-carousel-shadow'),...document.querySelectorAll('[data-testid^="map-card-shadow-"]')];
      window.__mapShadowPixelProbe={map,host,nav,mapVisibility:map.style.visibility,navVisibility:nav?.style.visibility,background:host.style.background,
        shadows:shadows.map(e=>[e,e.style.visibility]),points:[{name:'top',x:frame.x+frame.width/2,y:frame.top-1},
          {name:'bottom',x:frame.x+frame.width/2,y:frame.bottom+1},{name:'inside',x:frame.x+frame.width/2,y:frame.bottom-20},
          {name:'far',x:1,y:frame.bottom+1}]};
      map.style.visibility='hidden';if(nav)nav.style.visibility='hidden';host.style.background='#8c96a0';
      for(const[e]of __mapShadowPixelProbe.shadows)e.style.visibility='hidden';
    })()`);
    try {
      const reference = (await call('Page.captureScreenshot', {format:'png'})).data;
      await evaluate(`__mapShadowPixelProbe.shadows.forEach(([e,v])=>e.style.visibility=v)`);
      const shadow = (await call('Page.captureScreenshot', {format:'png'})).data;
      pixels[label] = await evaluate(`(async()=>{
        const decode=async data=>{const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height);};
        const a=await decode(${JSON.stringify(reference)}),b=await decode(${JSON.stringify(shadow)}),scale=a.width/innerWidth;
        return Object.fromEntries(__mapShadowPixelProbe.points.map(p=>{const i=(Math.floor(p.y*scale)*a.width+Math.floor(p.x*scale))*4;
          return[p.name,Math.max(...[0,1,2].map(c=>a.data[i+c]-b.data[i+c]))];}));
      })()`);
      assert.equal(pixels[label].inside, 0, 'Shadow must not darken the inside of the surface');
      assert.ok(pixels[label].far < 2, 'Shadow must not draw a band across the carousel');
    } finally {
      await evaluate(`(()=>{const p=__mapShadowPixelProbe;p.map.style.visibility=p.mapVisibility;if(p.nav)p.nav.style.visibility=p.navVisibility;p.host.style.background=p.background;p.shadows.forEach(([e,v])=>e.style.visibility=v);delete window.__mapShadowPixelProbe;})()`);
    }
  };

  await call('Emulation.setTouchEmulationEnabled', {enabled: true});
  await pressToggle(); await waitClosed(first); await delay(150);
  const closed = await evaluate(read);
  await capture(prefix + '-closed');
  assert.equal(closed.alpha, 0, 'Closed Liquid Glass must have zero added card shadow: ' + JSON.stringify(closed));
  verify([closed], 'closed');
  await probePixels('closed');
  assert.equal(pixels.closed.top, 0); assert.equal(pixels.closed.bottom, 0);
  assert.equal(closed.artwork, 0);
  assert.ok(closed.materialBorder !== '0px' || closed.blur !== 'none', 'Glass material is retained');
  await delay(180);
  assert.equal((await evaluate(read)).alpha, 0, 'No fading shadow left after the pill stops');

  const opening = (await record(`${toggle}.click()`)).frames;
  await waitOpen(first); verify(opening, 'tap open');
  assert.ok(opening.some(f => f.alpha > .02 && f.alpha < .98), 'Opening must expose intermediate shadow frames');
  assert.ok(opening.filter(f => f.h >= 160).every(f => f.alpha === 1), 'Spring overshoot cannot pulse alpha');
  await capture(prefix + '-open');
  await probePixels('open');
  assert.ok(pixels.open.top > 2 && pixels.open.bottom > 2, 'Expanded shadow must actually render');

  const held = [];
  await drag(first, 0, 116, {steps: 20, interval: 35, onStep: async step => {
    if (![7, 10, 14, 17].includes(step)) return;
    const before = await evaluate(read); await delay(90); const after = await evaluate(read);
    assert.ok(Math.abs(before.alpha - after.alpha) < .001, 'Held drag must not run a separate shadow tween');
    held.push(after); await capture(prefix + '-held-' + step);
    if (step === 14) await probePixels('intermediate');
  }});
  await waitClosed(first); verify(held, 'slow close held');
  assert.ok(held.some(f => f.alpha > 0 && f.alpha < 1));
  assert.ok(pixels.intermediate.bottom > 0 && pixels.intermediate.bottom < pixels.open.bottom, 'Intermediate pixels follow the fading alpha');
  const closing = (await record(`${toggle}.click()`, `if(!reversed && f.h>80 && f.h<140){ reversed=true; ${collapseFromKeyboard}; }`));
  await waitClosed(first); verify(closing.frames, 'reverse opening');
  assert.ok(closing.reversed, 'The opening reversal was exercised');
  const reopening = await record(`${toggle}.click()`, `if(!reversed && f.h>=159){reversed=true; ${collapseFromKeyboard};} else if(reversed && cycles===0 && f.h>80 && f.h<130){cycles++; ${toggle}.click();}`);
  await waitOpen(first); verify(reopening.frames, 'reopen while closing');
  assert.equal(reopening.cycles, 1, 'Reopening must interrupt an actual close');
  await drag(first, 0, 75, {steps: 15, interval: 30, hold: 120, cancel: true,
    mid: async () => { const f = await evaluate(read); verify([f], 'cancelled held drag'); assert.ok(f.alpha > 0 && f.alpha < 1); }});
  await waitOpen(first);
  await drag(first, -230, 0, {steps: 14, interval: 20}); await waitOpen(second);
  const neighborGeometry = await stateGeometry(second);
  for (const key of ['width','height','bottom','viewport','inset','navGap']) assert.ok(Math.abs(original[key]-neighborGeometry[key])<1, key+' unchanged');
  await pressToggle(); await waitClosed(second); await delay(140);
  const last = await evaluate(read);
  assert.equal(last.alpha, 0); assert.ok(last.neighbors.every(a => a === 0));
  await capture(prefix + '-second-closed');
  await pressToggle(); await waitOpen(second);
  assert.deepEqual(errors, [], 'No browser errors');
  fs.writeFileSync(path.join(__dirname, '../artifacts', prefix + '-frames.json'), JSON.stringify({closed,opening,held,reverse:closing.frames,reopen:reopening.frames,last,pixels}, null, 2));
  console.log('Cast-shadow pixels', JSON.stringify(pixels));
  console.log('PASS '+prefix+': zero closed shadow, continuous material-linked fade, held drag, cancellation, reversal, immediate reopen, clamped overshoot, original geometry/peek/swipe');
};
