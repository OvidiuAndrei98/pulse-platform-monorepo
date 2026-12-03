const assert = require('node:assert/strict');

module.exports = async function verifyMapCover({ next, call, evaluate, until, capture, delay,
  first, second, selector, height, toggle, drag, collapseFromKeyboard, pressToggle, waitOpen, waitClosed }) {
  const prefix = next ? 'next-map-cover' : 'expo-web-map-cover';
  // Sample the transformed photo and the inner mask, not the resting layout
  // sizes or the app's animation model. Count only frames with visible artwork.
  const read = id => `(${function readFrame(id) {
    const test = name => document.querySelector(`[data-testid="${name}"]`);
    const artwork = test(id.replace('map-event-card-', 'map-card-content-'));
    const image = artwork.querySelector('img');
    const a = (image ?? artwork).getBoundingClientRect();
    const m = artwork.parentElement.getBoundingClientRect();
    const r = getComputedStyle(artwork.parentElement);
    const transform = getComputedStyle(artwork).transform;
    return {
      h: m.height, w: m.width, gap: Math.max(m.right - a.right, a.left - m.left, m.bottom - a.bottom, a.top - m.top),
      cropDrift: Math.max(Math.abs(a.width - m.width), Math.abs(a.height - m.height)),
      artworkScale: transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a,
      bottom: m.bottom, trayTop: test('map-events-tray').getBoundingClientRect().top, top: m.top,
      topGap: a.top - m.top, centerX: (m.right + m.left) / 2,
      opacity: Number(getComputedStyle(artwork).opacity), xScale: a.width / image?.offsetWidth, yScale: a.height / image?.offsetHeight,
      ratio: image?.naturalWidth / image?.naturalHeight, clipped: r.overflow === 'hidden' && parseFloat(r.borderTopLeftRadius) > 0,
    };
  }.toString()})(${JSON.stringify(id)})`;
  const validate = (frames, label) => {
    const visible = frames.filter(f => f.opacity > .04);
    assert.ok(visible.length > 0, `${label} did not expose the photo`);
    const maxGap = Math.max(...visible.map(f => f.gap));
    assert.ok(visible.every(f => f.gap <= .55 && f.clipped && Math.abs(f.xScale - f.yScale) < .02), `${label}: ${JSON.stringify(visible.find(f => f.gap > .55 || !f.clipped || Math.abs(f.xScale - f.yScale) >= .02) || visible[0])}`);
    assert.ok(visible.every(f => Math.abs(f.centerX - visible[0].centerX) < 1), `${label} shifted horizontally`);
    return `${visible.length} visible frames, max gap ${maxGap.toFixed(2)}px`;
  };
  const record = (id, startingAction, followup = '') => evaluate(`new Promise(resolve => {
    const samples = [], start = performance.now(); let reversed = false, rapid = 0;
    ${startingAction};
    function tick() {
      const frame = ${read(id)};
      samples.push(frame);
      ${followup};
      if (performance.now() - start < 700) requestAnimationFrame(tick); else resolve({ samples, reversed, rapid });
    }
    requestAnimationFrame(tick);
  })`);
  const openAction = `${toggle}.click()`;
  const mid = 'frame.h > 60 && frame.h < 146';
  const summary = [];
  await call('Emulation.setTouchEmulationEnabled', {enabled:true});
  for (const [id, ratio] of [[first, 640 / 240], [second, 240 / 640]]) {
    if (id === second) {
      await drag(first, -300, 0);
      await waitOpen(second);
    }
    const image = `${selector(id.replace('map-event-card-', 'map-card-content-'))}?.querySelector('img')`;
    await until(`${image}?.naturalWidth > 0`);
    assert.ok(Math.abs((await evaluate(read(id))).ratio - ratio) < .01, 'Distinct source aspect ratio');
    const held = [];
    await drag(id, 0, 116, {steps: 12, interval: 26, onStep: async step => {
      if ([3, 6, 9].includes(step)) {
        const progress = 1 - step / 12;
        await delay(65);
        const frame = await evaluate(read(id));
        assert.ok(Math.abs(frame.h - (44 + 116 * progress)) < 2, JSON.stringify(frame));
        held.push(frame);
        await capture(`${prefix}-${id === first ? 'wide' : 'tall'}-${progress * 100}`);
      }
    }});
    await waitClosed(id);
    assert.equal(await evaluate(`${read(id)}.opacity`), 0);
    console.log(prefix, 'held at 75%, 50%, 25%', held.map(f => Number(f.topGap.toFixed(2))));
    summary.push(validate(held, 'Held 75%, 50%, 25%'));
    const { samples: opening } = await record(id, openAction);
    await waitOpen(id);
    assert.ok(opening.filter(f => f.h > 50 && f.h < 155).length >= 3, 'Opening shows intermediate frames');
    summary.push(validate(opening, 'Opening'));
    const settling = opening.filter(f => f.h >= 158);
    const bounced = settling.filter(f => f.h > 160.05);
    assert.ok(bounced.length > 0, 'The opening still overshoots');
    const drift = Math.max(...settling.map(f => f.cropDrift));
    assert.ok(drift < .06, `The crop moved ${drift.toFixed(3)} px during the settle`);
    assert.ok(bounced.every(f => Math.abs(f.artworkScale - 1) < 1e-5), 'Only the parent scales in the rebound');
    assert.ok(bounced.every(f => (next || f.top >= f.trayTop) && Math.abs(f.bottom - settling.at(-1).bottom) < .1), 'The top has room to overshoot without losing the bottom anchor');
    console.log(prefix, 'settle', { maxCropDrift: Number(drift.toFixed(3)), peakHeight: Number(Math.max(...bounced.map(f => f.h)).toFixed(3)) });
    const { samples: reverse, reversed: reversedClosing } = await record(id, collapseFromKeyboard, `if (!reversed && ${mid}) { reversed=true; ${openAction}; }`);
    await waitOpen(id);
    assert.ok(reversedClosing, 'A closing animation was reversed');
    assert.ok(Math.min(...reverse.map(f => f.h)) > 49 && Math.min(...reverse.map(f => f.h)) < 146);
    summary.push(validate(reverse, 'Reversed closing'));
    const { samples: closing } = await record(id, collapseFromKeyboard);
    await waitClosed(id);
    summary.push(validate(closing, 'Closing'));
    const { samples: reverseOpen, reversed: reversedOpening } = await record(id, openAction, `if (!reversed && ${mid}) { reversed=true; ${collapseFromKeyboard}; }`);
    await waitClosed(id);
    assert.ok(reversedOpening, 'An opening animation was reversed');
    assert.ok(Math.max(...reverseOpen.map(f => f.h)) > 60 && Math.max(...reverseOpen.map(f => f.h)) < 159);
    summary.push(validate(reverseOpen, 'Reversed opening'));
    const { samples: quick, rapid } = await record(id, openAction, `if (${mid} && rapid < 4) {
      if (rapid++ % 2 === 0) { ${collapseFromKeyboard}; } else { ${openAction}; }
    }`);
    await waitOpen(id);
    assert.equal(rapid, 4, 'Four rapid alternating commands interrupted the morph');
    summary.push(validate(quick, 'Rapid alternating requests'));
    assert.ok(await evaluate(`${height(id)} >= 159`));
  }
  await pressToggle(); await waitClosed(second);
  console.log(prefix, summary.join(' | '));
};
