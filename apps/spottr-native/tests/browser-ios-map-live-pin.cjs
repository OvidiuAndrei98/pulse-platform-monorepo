const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowser } = require('./browser-harness.cjs');

const dist = path.resolve(__dirname, '../../../.dev/map-live-aura-browser');
process.env.SPOTTR_WEB_DIST = dist;
fs.mkdirSync(dist, { recursive: true });
fs.copyFileSync(path.resolve(__dirname, '../src/map/webview/event-map.html'), path.join(dist, 'map.html'));

async function record({ call, evaluate, until, delay, onCDPEvent }, file) {
  const frames = [];
  const remove = onCDPEvent(({ method, params }) => {
    if (method !== 'Page.screencastFrame') return;
    void call('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
    frames.push({ data: params.data, time: params.metadata.timestamp });
  });
  await evaluate(`setMap({selected:'future'})`);
  await until(`pin('live').dataset.selected==='false' && window.artwork('live').getAnimations().length===0`);
  await call('Page.startScreencast', { format: 'png', maxWidth: 390, maxHeight: 844, everyNthFrame: 1 });
  await evaluate(`{
    for (const animation of window.pinAnimations('live')) { animation.currentTime = 0; animation.play(); }
    setTimeout(() => { pin('live').click(); setMap({selected:'live'}); }, 1500);
  }`);
  await delay(3900);
  await call('Page.stopScreencast'); remove();
  assert.ok(frames.length > 12, 'Capture real browser frames through the pulse');
  const clip = frames.map(({ data, time }) => ({ data, time: (time - frames[0].time) * 1000 }));
  const mimeType = path.extname(file) === '.mp4' ? 'video/mp4;codecs=avc1.42001e' : 'video/webm;codecs=vp9';
  await call('Page.navigate', { url: 'about:blank' });
  await evaluate(`void (async () => {
    const frames = ${JSON.stringify(clip)};
    const images = await Promise.all(frames.map(frame => new Promise((resolve, reject) => {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = reject;
      img.src = 'data:image/png;base64,' + frame.data;
    })));
    const canvas = document.createElement('canvas');canvas.width = images[0].width;canvas.height = images[0].height;
    document.body.append(canvas); const ctx=canvas.getContext('2d'), stream=canvas.captureStream(30), chunks=[];
    const recorder=new MediaRecorder(stream,{mimeType:${JSON.stringify(mimeType)},videoBitsPerSecond:1600000});
    recorder.ondataavailable=event=>chunks.push(event.data);
    recorder.onstop=()=>{ const reader=new FileReader(); reader.onload=()=>window.encodedClip=reader.result; reader.readAsDataURL(new Blob(chunks,{type:recorder.mimeType})); };
    ctx.drawImage(images[0],0,0); recorder.start(); const start=performance.now();
    for (let i=1;i<images.length;i++) {
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,frames[i].time-(performance.now()-start))));
      ctx.drawImage(images[i],0,0);
    }
    await new Promise(resolve=>setTimeout(resolve,250)); recorder.stop(); stream.getTracks().forEach(track=>track.stop());
  })()`);
  await until(`window.encodedClip`, 18000);
  fs.writeFileSync(file, Buffer.from((await evaluate('window.encodedClip')).split(',')[1], 'base64'));
}

withBrowser(async browser => {
  const { base, call, evaluate, until, errors } = browser;
  if (process.env.SPOTTR_PIN_REFERENCE) {
    const src = fs.readFileSync(process.env.SPOTTR_PIN_REFERENCE).toString('base64');
    await evaluate(`void (async()=>{
      const video=document.createElement('video');video.muted=true;video.preload='auto';
      video.src='data:video/mp4;base64,${src}';document.body.append(video);
      await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=reject});
      const sequence=document.createElement('canvas');sequence.width=390;sequence.height=675;document.body.replaceChildren(sequence);
      const ctx=sequence.getContext('2d');ctx.fillStyle='#111';ctx.fillRect(0,0,390,675);
      for (let i=0;i<5;i++) {
        const time=(i+1)*Math.min(video.duration/6,.25);
        await new Promise(resolve=>{video.onseeked=resolve;video.currentTime=time});
        const height=125,width=height*video.videoWidth/video.videoHeight;
        ctx.drawImage(video,(390-width)/2,i*135,width,height);
        ctx.font='12px system-ui';ctx.fillStyle='white';ctx.fillText(time.toFixed(2)+' s',12,20+i*135);
      }
      window.pinReferenceReady=true;
    })()`);
    await until('window.pinReferenceReady');
    const image = await call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(require('node:os').tmpdir(), 'spottr-live-pin-reference.png'), Buffer.from(image.data, 'base64'));
  }
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.mapMessages=[];
    window.ReactNativeWebView={postMessage: raw => window.mapMessages.push(JSON.parse(raw))};
    window.pin = id => document.querySelector('[data-testid="map-pin-' + id + '"]');
    window.artwork = id => window.pin(id).querySelector('.spottr-ios-pin-artwork');
    window.pinAnimations = id => window.pin(id).getAnimations({ subtree:true }).filter(a => a instanceof CSSAnimation);
    window.setMap = patch => { Object.assign(window.mapState, patch); window.postMessage(JSON.stringify(window.mapState), '*'); };
    window.readPin = (id, ms) => {
      const pin=window.pin(id), body=pin.querySelector('.spottr-ios-pin-body'), aura=pin.querySelector('.spottr-ios-pin-aura'), core=pin.querySelector('.spottr-ios-pin-glow-core');
      for(const animation of window.pinAnimations(id)){ animation.pause(); animation.currentTime=ms; }
      const tip=new DOMPoint(16,32.5).matrixTransform(body.getScreenCTM());
      const center=new DOMPoint(16,18.25).matrixTransform(body.getScreenCTM());
      const view=body.getBoundingClientRect();const size=pin.getBoundingClientRect();
      const outline=pin.querySelector('.spottr-ios-pin-outline');
      return { tip:[tip.x,tip.y], center:[center.x,center.y], size:[view.width,view.height], hit:[size.width,size.height],
        outline:outline?{bounds:outline.getBoundingClientRect().toJSON(),animationCount:outline.getAnimations({subtree:true}).length}:null,
        transform:getComputedStyle(body).transform, aura: aura?Number(getComputedStyle(aura).opacity):null,
        auraScale: aura?new DOMMatrix(getComputedStyle(aura).transform).a:null,
        glow:core?Number(getComputedStyle(core).opacity):null,
        glowScale:core?new DOMMatrix(getComputedStyle(core).transform).a:null };
    };
  ` });
  await call('Page.navigate', { url: base + '/map.html' });
  await until(`window.mapMessages.some(message => message.type==='ready')`);
  const center = { latitude: 44.4323, longitude: 26.1063 };
  const events = [
    { ...center, id: 'live', title: 'LIVE preview', live: true },
    { ...center, longitude: 26.10665, id: 'future', title: 'Future at the nearby venue', live: false },
    { latitude: 44.46, longitude: 26.18, id: 'offscreen', title: 'LIVE offscreen', live: true },
  ];
  const state = { events, center, zoom: 18, selected: 'future', location: null, focus: null,
    iosEventPins: true, pinMotionActive: true, attributionBottom: 10, reducedMotion: false, label: 'Events map', clusterLabel: '{count} events' };
  await evaluate(`window.mapState=${JSON.stringify(state)};setMap({})`);
  await until(`pin('live')?.dataset.pinInView==='true' && pinAnimations('live').length===4`);
  await until(`pin('offscreen')?.dataset.pinInView==='false'`);
  assert.ok(await evaluate(`pinAnimations('offscreen').every(animation=>animation.playState==='paused')`));
  assert.equal(await evaluate(`pin('future').dataset.selected`), 'true');
  assert.equal(await evaluate(`pin('future').querySelector('.spottr-ios-pin-aura')===null`), true);
  assert.equal(await evaluate(`pin('live').dataset.selected`), 'false');
  assert.equal(await evaluate(`getComputedStyle(pin('live'),'::after').content`), 'none');
  assert.equal(await evaluate(`pin('live').querySelector('.spottr-map-live-badge').textContent`),'LIVE');
  const expectedPath = 'M10 4H21L27 10V20Q27 24 23 27L17 32Q16 33 15 32L9 27Q5 24 5 20V9Q5 4 10 4Z';
  const paint = await evaluate(`['body','aura'].map(part=>{const svg=pin('live').querySelector('.spottr-ios-pin-'+part),path=svg.querySelector('path');return [path.getAttribute('d'),path.getAttribute('fill'),path.getAttribute('stroke'),svg.getAttribute('viewBox')];})`);
  assert.deepEqual(paint, Array.from({ length: 2 }, () => [expectedPath, '#FF0050', null, '0 0 32 36']));
  assert.equal(await evaluate(`pin('live').querySelector('.spottr-ios-pin-glow clipPath path').getAttribute('d')`), expectedPath);
  const outlinePaint = await evaluate(`(()=>{
    const svg=pin('future').querySelector('.spottr-ios-pin-outline'),clip=svg.querySelector('clipPath'),path=svg.querySelector(':scope > path');
    return [path.getAttribute('d'),path.getAttribute('fill'),path.getAttribute('stroke'),parseFloat(path.getAttribute('stroke-width')),clip.firstElementChild.getAttribute('d'),path.getAttribute('clip-path')==='url(#'+clip.id+')'];
  })()`);
  assert.deepEqual(outlinePaint, [expectedPath, 'none', '#FFF4F7', 2/(32.2/32*1.15), expectedPath, true]);
  const stops = await evaluate(`Array.from(pin('live').querySelectorAll('radialGradient stop'), stop => [Number(stop.getAttribute('offset')), Number(stop.getAttribute('stop-opacity')), stop.getAttribute('stop-color')])`);
  assert.deepEqual(stops, [[0,.85,'#FF647F'],[.25,.74,'#FF647F'],[.5,.46,'#FF647F'],[.75,.14,'#FF647F'],[1,0,'#FF647F']]);
  assert.match(await evaluate(`getComputedStyle(pin('live').querySelector('.spottr-ios-pin-aura')).filter`), /^blur\(/);
  const read = ms => evaluate(`readPin('live',${ms})`);
  const start=await read(0), inside=await read(160), handoff=await read(240), overlap=await read(350), tail=await read(750), rest=await read(1500);
  assert.ok(Math.abs(start.size[0]-32.2)<.02 && Math.abs(start.size[1]-36.8)<.02);
  assert.deepEqual(start.hit,[44,44]);
  assert.equal(await evaluate(`getComputedStyle(pin('live')).overflow`),'visible');
  for (const sample of [inside,handoff,overlap,tail,rest]) {
    assert.deepEqual(sample.size,start.size); assert.deepEqual(sample.hit,start.hit); assert.deepEqual(sample.tip,start.tip);
    assert.equal(sample.transform,'none');
  }
  assert.equal(inside.aura,0);assert.ok(inside.glow>.8);
  assert.ok(inside.glowScale<handoff.glowScale);
  assert.ok(handoff.glowScale>1.3, 'The visible shoulder approaches the edge as the exterior wave starts');
  assert.equal(handoff.aura,0);assert.equal(handoff.glow,1);
  assert.ok((await read(89)).glow<1);
  assert.equal((await read(90)).glow,1);
  assert.ok((await read(241)).glow<1);
  assert.ok(Math.abs(overlap.aura-.42)<.001 && overlap.glow>.2);
  assert.ok(overlap.glowScale>handoff.glowScale);
  assert.ok((await read(465)).glowScale < 2.55);
  const expanded=await read(495);
  assert.ok(Math.abs(expanded.glowScale-2.55)<.001 && expanded.glow>.15);
  assert.equal(tail.glow,0);assert.ok(tail.aura>0&&tail.aura<overlap.aura&&tail.auraScale>overlap.auraScale);
  assert.equal(rest.aura,0); assert.equal(rest.auraScale,1.38);
  assert.equal(start.outline,null);
  const selecting = await evaluate(`(async()=>{
    const node=artwork('live'),waves=pinAnimations('live');
    pin('live').click();setMap({selected:'live'});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(!pin('live').querySelector('.spottr-ios-pin-outline') || pin('future').querySelector('.spottr-ios-pin-outline')) throw Error('Wrong selection outline');
    if(pinAnimations('live').some(a=>!waves.includes(a))) throw Error('Selection restarted the LIVE pulse');
    const transition=node.getAnimations().find(a=>a.transitionProperty==='transform');
    if(!transition) throw Error('Selection must scale smoothly');
    transition.pause();
    const frames=[0,55,110,220].map(ms=>{transition.currentTime=ms;return readPin('live',350)});
    transition.finish();
    return frames;
  })()`);
  assert.ok(Math.abs(selecting[0].size[0]-start.size[0])<.03);
  assert.ok(selecting.every((frame,i)=>i===0 || frame.size[0]>selecting[i-1].size[0]));
  assert.ok(selecting.every(frame=>Math.hypot(frame.tip[0]-start.tip[0],frame.tip[1]-start.tip[1])<.04));
  const selected = await read(350), selectedRest = await read(1500);
  assert.deepEqual(selected.outline,selectedRest.outline);
  assert.equal(selected.outline.animationCount,0);
  assert.ok(selected.aura>.3 && selected.glow>.2);
  assert.ok(selected.size.every((value,i)=>Math.abs(value/start.size[i]-1.15)<.003));
  assert.deepEqual(selected.size,selectedRest.size);
  assert.deepEqual(selected.hit,[44,44]);
  // MapLibre rounds marker placement to whole pixels after pan/zoom.
  assert.ok(Math.hypot(selected.tip[0]-start.tip[0],selected.tip[1]-start.tip[1])<.04,'Tip remains fixed during selection');
  const point = await evaluate(`mapMessages.filter(msg=>msg.type==='point').at(-1).point`);
  assert.ok(Math.hypot(selected.tip[0]-point.x,selected.tip[1]-point.y)<1.25, 'Visible tip matches projected map coordinate');
  assert.equal(await evaluate(`mapMessages.some(msg=>msg.type==='select'&&msg.id==='live')`),true);
  await evaluate(`setMap({reducedMotion:true})`);
  await until(`pinAnimations('live').length===0 && readPin('live',0).aura>0 && readPin('live',0).glow===0`);
  assert.deepEqual((await read(0)).outline, selectedRest.outline);
  await evaluate(`setMap({selected:'future'})`);
  await until(`pin('future').dataset.selected==='true'`);
  assert.equal(await evaluate(`artwork('future').getAnimations().length`),0);
  await evaluate(`setMap({selected:'live'})`);
  await until(`pin('live').dataset.selected==='true'`);
  await evaluate(`setMap({reducedMotion:false,pinMotionActive:false})`);
  await until(`pinAnimations('live').every(animation=>animation.playState==='paused')&&readPin('live',0).aura===0`);
  await evaluate(`setMap({pinMotionActive:true,zoom:12})`);
  await until(`!pin('live')&&!!document.querySelector('.spottr-map-cluster')`);
  await evaluate(`setMap({zoom:18})`);
  await until(`pin('live') && pinAnimations('live').length===4 && Math.abs(Number(document.querySelector('#map').dataset.zoom)-18)<.001 && getComputedStyle(pin('live')).opacity==='1' && !document.querySelector('button[aria-hidden=true]')`);
  const sampleFrame = async (ms, name) => {
    const { center, size } = await read(ms);
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    const [rgb, side, outline, outside] = await evaluate(`(async()=>{
      const img = new Image(); img.src='data:image/png;base64,${data}'; await img.decode();
      const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
      const read=x=>Array.from(ctx.getImageData(x,${Math.floor(center[1])},1,1).data).slice(0,3);
      const flank=${Math.floor(center[0]+10.55*size[0]/32)};
      return [read(${Math.floor(center[0])}),read(${Math.floor(center[0]+size[0]*.25)}),
        [-1,0,1].reduce((sum,dx)=>sum+read(flank+dx)[1],0),read(${Math.floor(center[0]+12.5*size[0]/32)})];
    })()`);
    if (process.env.SPOTTR_PIN_RECORDING) fs.writeFileSync(path.join(path.dirname(process.env.SPOTTR_PIN_RECORDING), name+'.png'), Buffer.from(data, 'base64'));
    return { center, size, rgb, side, outline, outside };
  };
  const idleSelected = await sampleFrame(1500, 'spottr-pin-selected-no-wave');
  const waveSelected = await sampleFrame(350, 'spottr-pin-selected-exterior');
  await evaluate(`pin('live').querySelector('.spottr-ios-pin-outline').style.visibility='hidden'`);
  const withoutOutline = await sampleFrame(1500, 'spottr-pin-selected-no-outline-reference');
  await evaluate(`pin('live').querySelector('.spottr-ios-pin-outline').style.visibility=''`);
  await evaluate(`setMap({selected:'future'})`);
  await until(`!pin('live').querySelector('.spottr-ios-pin-outline')&&artwork('live').getAnimations().length===0`);
  const baseFrame = await sampleFrame(1500, 'spottr-pin-495-rest');
  const earlyFrame = await sampleFrame(90, 'spottr-pin-495-center');
  const peakFrame = await sampleFrame(230, 'spottr-pin-495-edge');
  assert.deepEqual(baseFrame.center, peakFrame.center);
  assert.deepEqual(baseFrame.size, peakFrame.size);
  assert.deepEqual(baseFrame.rgb, [255,0,80]);
  assert.ok(peakFrame.rgb.every((value,i)=>Math.abs(value-[255,85,120][i])<=4), `Unexpected composited color ${peakFrame.rgb}`);
  assert.ok(earlyFrame.rgb[1]>75, 'The core is already bright before the glow reaches the sides');
  assert.deepEqual(earlyFrame.side, baseFrame.side, 'The same off-center pixel still shows the base color');
  assert.ok(peakFrame.side[1]-earlyFrame.side[1]>20, 'The off-center pixel lights up as the glow spreads');
  // At 1x DPR the one-point border can fall across two antialiased pixels.
  assert.ok(idleSelected.outline-withoutOutline.outline>150, 'The warm outline paints at actual map size');
  // The permanent idle glow adds a compositing layer; allow one channel level
  // of GPU rounding while still rejecting any visible outline outside the mask.
  assert.ok(idleSelected.outside.every((value,i)=>Math.abs(value-withoutOutline.outside[i])<=1),'The outline does not extend outside the path');
  assert.ok(waveSelected.outline>=idleSelected.outline-3,'The warm outline remains visible during the wave');
  assert.ok(waveSelected.outside[0]>idleSelected.outside[0]+10,'The exterior wave is visible after the inside glow');
  console.log('Center pixel at the same zoom:', baseFrame.rgb, '→', peakFrame.rgb);
  console.log('Off-center pixel at the same zoom:', earlyFrame.side, '→', peakFrame.side);
  assert.deepEqual(errors, []);
  if (process.env.SPOTTR_PIN_RECORDING) await record(browser, process.env.SPOTTR_PIN_RECORDING);
  await call('Page.navigate',{url:'about:blank'});
  await until(`location.href==='about:blank' && document.readyState==='complete'`);
  await call('Page.close');
  console.log('PASS iOS WebView map in Chromium: radial travel, static clipped outline, pinned geometry, touch bounds, Reduce Motion, visibility and clusters');
}).catch(error => { console.error(error); process.exitCode = 1; });
