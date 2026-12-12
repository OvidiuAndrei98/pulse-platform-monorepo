const assert = require('node:assert/strict');

module.exports = async function localFlow({
  next,
  call,
  evaluate,
  until,
  click,
  capture,
  delay,
  errors,
  drag,
  selector,
  pin,
  first,
  second,
  third,
  toggle,
  closeDetails,
  dialog,
  pressToggle,
  collapseFromKeyboard,
  waitOpen,
}) {
  const name = next ? 'next' : 'expo-web';
  const map = selector('event-map');
  const cardNumbers =
    'Array.from(document.querySelectorAll(\'[data-testid^="map-event-card-"]\'), n=>Number(n.dataset.testid.slice(-2)))';
  const expectCards = async (ids) => {
    await until(
      `JSON.stringify(${cardNumbers}.sort((a,b)=>a-b))===${JSON.stringify(JSON.stringify([...ids].sort((a, b) => a - b)))}`,
    );
  };
  const zoom = () => evaluate(`Number(${map}.dataset.zoom)`);
  const showNearbyPins = async (ids) => {
    const available = `[${ids.map(pin).join(',')}].every(Boolean)`;
    for (let i=0; i<10 && !(await evaluate(available)); i++) {
      await delay(475);
      if (!(await evaluate(available))) await click('map-zoom-in');
    }
    await until(available);
  };
  try {
    await showNearbyPins([1,2,3]);
    await until(`[${pin(1)},${pin(2)},${pin(3)}].every(el=>el?.dataset.totalCount==="1")`);
  } catch (error) {
    console.error(
      name,
      await evaluate(
        `({camera:{...${map}.dataset},markers:[...document.querySelectorAll('.spottr-map-pin,.spottr-map-cluster')].map(e=>[e.dataset.testid,e.title])})`,
      ),
    );
    throw error;
  }
  assert.equal(await evaluate(`document.querySelector('.spottr-map-venue-count,.spottr-ios-pin-stack-back')`), null);
  assert.equal(await evaluate("document.querySelectorAll('.spottr-map-connectors').length"),0);
  assert.equal(await evaluate(`${pin(3)}.querySelector('.spottr-map-venue-count')`), null);
  await delay(500); // Wait for the initiating MapLibre flight to finish before checking that a venue tap holds its camera.
  const expanded = await zoom();
  await click('map-pin-' + first.slice(-36));
  await waitOpen(first);
  await expectCards([1, 2]);
  assert.equal(await zoom(), expanded, 'A venue opens its cards at the same camera');
  await capture(name + '-venue-local-cards');

  await call('Emulation.setTouchEmulationEnabled', { enabled: true });
  const verifyCheckout = async (card, n) => {
    const ticket = 'Entry for event ' + n;
    await click(card);
    await until(`${dialog}?.textContent.includes('${ticket}') && ${dialog}.textContent.includes('Map event ${n}')`);
    const buyButton = next ? "document.querySelector('[data-event-sheet-actions] button:last-child')" : selector('event-continue');
    await until(`${buyButton} && !${buyButton}.disabled && ${buyButton}.getAttribute('aria-disabled')!=='true'`);
    await evaluate(`${buyButton}.click()`);
    const checkout = next ? `${selector('checkout-next')}?.closest('[role="dialog"]')` : selector('checkout-screen');
    await until(`${checkout}?.textContent.includes('${ticket}')`);
    const content = await evaluate(checkout+'.textContent');
    assert.ok(content.includes(String(40+n*7)), 'Checkout shows the price of event '+n);
    assert.ok(!content.includes('Entry for event '+(n===1?2:1)), 'Checkout contains only this event’s tier');
    assert.ok(await evaluate(`window.__qa.requests.includes('/events/'+${JSON.stringify(card.slice(-36))})`));
    if(next)await evaluate(`${checkout}.querySelector('header button').click()`);
    else await click('checkout-close');
    await until(`!${selector(next ? 'checkout-next' : 'checkout-screen')}`);
    await until(`${dialog}?.textContent.includes('${ticket}')`);
    await closeDetails();
    await waitOpen(card);
  };
  assert.equal(await evaluate(`${pin(1)}.dataset.live`), 'false');
  assert.equal(await evaluate(`${pin(2)}.dataset.live`), 'true');
  await verifyCheckout(first,1);
  await drag(first, 190, 0);
  await waitOpen(second);
  await until(`${pin(2)}?.dataset.live==='true' && !!${pin(2)}.querySelector('.spottr-map-live-badge')`);
  await verifyCheckout(second,2);
  await evaluate(`${pin(3)}.click()`);
  await waitOpen(third);
  await evaluate(`${pin(2)}.click()`);
  await waitOpen(second);
  await expectCards([1, 2]);
  await drag(second, -190, 0);
  await waitOpen(first);
  await until(`${pin(1)}?.dataset.selected==='true'`);
  await evaluate(`${pin(1)}.click()`);
  await waitOpen(first);
  await expectCards([1, 2]);
  await drag(first, 0, 66, { cancel: true });
  await waitOpen(first);
  await expectCards([1, 2]);
  const centerBefore = await evaluate(`${map}.dataset.longitude`);
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: 160,
    y: 270,
    button: 'left',
    clickCount: 1,
  });
  for (let i = 1; i <= 5; i++) {
    await call('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: 160 + i * 14,
      y: 270 + i * 2,
      button: 'left',
      buttons: 1,
    });
    await delay(22);
  }
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 230,
    y: 280,
    button: 'left',
    clickCount: 1,
  });
  await until(`${map}.dataset.longitude !== ${JSON.stringify(centerBefore)}`);
  await click('map-zoom-out');
  await waitOpen(first);
  await expectCards([1, 2]);

  await evaluate('mapFramesSince("close")');
  await pressToggle();
  await until(
    `${toggle}.getAttribute('aria-expanded')==='false' && !document.querySelector('.spottr-map-pin[data-selected=true],.spottr-map-cluster[data-selected=true]')`,
  );
  assert.match(await evaluate(`${toggle}.textContent`), /6 events/);
  await evaluate('mapFramesSince("open")');
  await click('map-carousel-toggle');
  await waitOpen(first);
  await until(`${selector(third)}`);
  await capture(name + '-general-cards-return');

  // Restore the two distinct venue targets after the manual zoom-out.
  await showNearbyPins([1,3]);
  await evaluate(`${pin(1)}.click()`);
  await waitOpen(first);
  const interruptedHeight = await evaluate(`new Promise(resolve=>{
    ${collapseFromKeyboard};
    const start=performance.now();
    function interrupt(){
      const height=${selector('map-carousel-material')}.getBoundingClientRect().height;
      if(height<150 && height>50){${pin(3)}.click();resolve(height);}
      else if(performance.now()-start>2000)resolve(null);
      else requestAnimationFrame(interrupt);
    }
    requestAnimationFrame(interrupt);
  })`);
  assert.ok(interruptedHeight > 50 && interruptedHeight < 150, 'Second pin interrupted a moving local card');
  const restored = `(() => {
    const card=${selector(third)},tray=${selector('map-events-tray')};
    const rect=card?.getBoundingClientRect(),outer=tray.getBoundingClientRect();
    return ${toggle}.getAttribute('aria-expanded')==='true' && card?.tabIndex===0 &&
      Math.abs(rect.height-160)<1 && Math.abs(rect.left+rect.width/2-outer.left-outer.width/2)<1;
  })()`;
  await until(restored);
  await delay(600);
  assert.equal(await evaluate(restored), true);
  assert.ok(await evaluate(`!!${selector(first)}`), 'Single pin switches back to general cards');

  await showNearbyPins([4,5,6]);
  let settled = false;
  for (let i = 0; i < 8 && !settled; i++) {
    const before = await zoom();
    await delay(150);
    settled = (await zoom()) === before;
  }
  assert.ok(settled, 'Previous manual zoom settled');
  const zoomBefore = await zoom();
  // Manual pan may leave this fixed-location pin outside the viewport.
  // Read the local cards through the same keyboard activation as a focused pin.
  await evaluate(`${pin(4)}.focus({preventScroll:true})`);
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
  await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  const fourth = first.slice(0, -1) + '4',
    fifth = first.slice(0, -1) + '5';
  await waitOpen(fourth);
  await expectCards([4, 5, 6]);
  assert.equal(await zoom(), zoomBefore, 'Coincident venues open without a camera command');
  await drag(fourth, -185, 0);
  await waitOpen(fifth);
  await capture(name + '-coincident-local-cards');

  await call('Emulation.setTouchEmulationEnabled', { enabled: false });
  const sheet = selector('discovery-filters-sheet');
  const openFilters = async () => {
    await click('event-filters');
    await until(sheet);
    await delay(550); // Match the existing discovery sheet's opening transition.
  };
  await openFilters();
  await click('filters-close');
  await until(`!${sheet}`);
  await waitOpen(fifth);
  await expectCards([4, 5, 6]);
  await openFilters();
  const techno = `[...${sheet}.querySelectorAll('button,[role="button"]')].find(e=>e.textContent.trim().toLowerCase()==='techno')`;
  await until(techno);
  await evaluate(`${techno}.click()`);
  await until(`${techno}.getAttribute('aria-pressed')==='true'`);
  await evaluate(`${selector('apply-filters')}.click()`);
  await until(`!${sheet} && !!${selector('applied-filter-count')}`);
  await until(`!!${selector(third)}`);
  await waitOpen(fifth);
  await until(`${pin(5)}?.dataset.totalCount==='1' && !${pin(5)}.querySelector('.spottr-ios-pin-stack-back')`);

  await openFilters();
  await evaluate(`${techno}.click()`);
  const pop = techno.replace("'techno'", "'pop'");
  await evaluate(`${pop}.click()`);
  await until(`${pop}.getAttribute('aria-pressed')==='true' && ${techno}.getAttribute('aria-pressed')==='false'`);
  await evaluate(`${selector('apply-filters')}.click()`);
  await until(`!${sheet} && !${toggle} && !document.querySelector('.spottr-map-pin,.spottr-map-cluster') && /no events/i.test(document.body.innerText)`);

  const frames = await evaluate('mapFrames');
  for (const [phase, intervals] of Object.entries(frames)) {
    intervals.sort((a, b) => a - b);
    assert.ok(intervals.length > 4);
    console.log('Chrome frame intervals ' + name + ' ' + phase, {
      samples: intervals.length,
      medianMs: intervals[Math.floor(intervals.length * 0.5)].toFixed(1),
      p95Ms: intervals[Math.floor(intervals.length * 0.95)].toFixed(1),
    });
  }
  assert.deepEqual(errors, []);
  await call('Page.navigate', { url: 'about:blank' });
  await until("location.href === 'about:blank' && document.readyState === 'complete'");
  await call('Page.close');
  console.log(
    'PASS ' +
      name +
      ' geographic cluster → three event pins; local LIVE and future parties, distinct tickets and checkout, repeat tap, cancel, pan, zoom, full close, interrupted close, coincident venues and filtering 3 → 1 → 0',
  );
};
