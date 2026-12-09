const assert = require('node:assert/strict');

module.exports = async function verifyCardRendering({ next, call, evaluate, until, capture, delay,
  first, second, selector, drag, pressToggle, waitOpen, waitClosed, stateGeometry, errors }) {
  const baseline = process.env.MAP_RENDERING_BASELINE === '1';
  const prefix = (next ? 'next' : 'expo') + '-map-rendering-' + (baseline ? 'before' : 'after');
  const original = await stateGeometry(first);
  const read = id => `(() => {
    const button=${selector(id)}, card=button.parentElement, r=card.getBoundingClientRect();
    const clips=[];let node=card.parentElement;
    while(node && node!==document.body){
      const style=getComputedStyle(node), a=node.getBoundingClientRect();
      if(['hidden','clip','scroll','auto'].includes(style.overflowY))clips.push({test:node.dataset.testid,top:r.top-a.top,bottom:a.bottom-r.bottom});
      node=node.parentElement;
    }
    const rim=card.lastElementChild;
    const tray=document.querySelector('[data-testid="map-events-tray"]');
    const shadows=[...tray.querySelectorAll('*')].map(e=>getComputedStyle(e).boxShadow).filter(s=>s!=='none' && !s.includes('inset'));
    return {clips,clip:getComputedStyle(card).clipPath,rim:rim.tagName.toLowerCase(),path:rim.querySelector('path')?.getAttribute('d'),
      shadows,background:getComputedStyle(tray).backgroundColor,
      box:r.toJSON(),hit:button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  })()`;
  const initial=await evaluate(read(first));
  assert.match(initial.clip,/^path\(/);
  console.log('Initial card rendering',JSON.stringify({clips:initial.clips,box:initial.box,rim:initial.rim,continuousPath:!!initial.path}));
  await capture(prefix+'-first');
  if (!baseline) {
    assert.ok(initial.clips.every(c=>c.top>=17 && c.bottom>=25),'Every clipping ancestor leaves the 14px blur + 4px offset room: '+JSON.stringify(initial.clips));
    assert.ok(initial.path,'iPhone web rim follows a continuous SVG path rather than a circular CSS border');
    assert.ok(initial.hit,'Decoration does not intercept the card');
    assert.equal(initial.background,'rgba(0, 0, 0, 0)','Extra drawing space stays transparent');
    assert.ok(initial.shadows.length>0 && initial.shadows.every(s=>Math.abs(Number(s.match(/rgba\(0, 0, 0, ([\d.]+)\)/)?.[1])-.288)<=1/255),'Outer shadow is softened consistently: '+JSON.stringify(initial.shadows));
    assert.ok(await evaluate(`(()=>{const r=${selector(first)}.getBoundingClientRect();return [r.top-10,r.bottom+8].every(y=>!document.elementFromPoint(r.x+r.width/2,y)?.closest('[data-testid="map-events-tray"]'));})()`),'The added shadow area does not intercept map touches');
  }
  if (!baseline) {
    await verifyShadowPixels({call,evaluate,capture,selector,id:first,prefix});
    await verifyRimPixels({call,evaluate,capture,selector,id:first,prefix});
  }
  await drag(first,-220,0,{steps:14,interval:16});
  await waitOpen(second);
  const middle=await evaluate(read(second));
  await capture(prefix+'-middle');
  const secondGeometry=await stateGeometry(second);
  for(const key of ['width','height','bottom','viewport','inset','navGap']) assert.ok(Math.abs(original[key]-secondGeometry[key])<1,key+' stays fixed');
  if(!baseline){
    assert.ok(middle.clips.every(c=>c.top>=17 && c.bottom>=25));
    assert.ok(middle.path && middle.hit);
  }
  await pressToggle();await waitClosed(second);
  await capture(prefix+'-pill');
  await pressToggle();await waitOpen(second);
  const restored=await stateGeometry(second);
  for(const key of ['width','height','bottom','viewport','inset','navGap']) assert.ok(Math.abs(original[key]-restored[key])<1,key+' survives morph');
  await capture(prefix+'-restored');
  const third=first.replace(/1$/, '3');
  await drag(second,-220,0,{steps:14,interval:16});await waitOpen(third);
  await capture(prefix+'-last');
  await evaluate(`${selector('map-pin-00000000-0000-4000-8000-000000000001')}.click()`);
  await waitOpen(first);
  const fromPin=await stateGeometry(first);
  for(const key of ['width','height','bottom','viewport','inset','navGap']) assert.ok(Math.abs(original[key]-fromPin[key])<1,key+' survives selecting another pin');
  await capture(prefix+'-pin-selection');
  assert.deepEqual(errors,[]);
  console.log('PASS '+(next?'Next':'Expo Web')+' iPhone browser card clipping, rim, swipe and morph'+(baseline?' baseline':''));
};

async function verifyShadowPixels({call,evaluate,capture,selector,id,prefix}) {
  await evaluate(`(()=>{
    const map=${selector('event-map')},host=map.parentElement,nav=document.querySelector('[data-bottom-nav-glass]')||${selector('tab-bar')};
    const nodes=[...${selector('map-events-tray')}.querySelectorAll('*')].filter(e=>getComputedStyle(e).boxShadow!=='none');
    const r=${selector(id)}.getBoundingClientRect();
    window.__shadowProbe={map,host,nav,mapVisibility:map.style.visibility,navVisibility:nav?.style.visibility,background:host.style.background,
      nodes:nodes.map(e=>[e,e.style.boxShadow]),points:[-26,-10,-1,1,10,26].map(d=>({d,x:r.x+r.width/2,y:d<0?r.top+d:r.bottom+d}))};
    map.style.visibility='hidden';if(nav)nav.style.visibility='hidden';host.style.background='#8c96a0';
    for(const[e]of __shadowProbe.nodes)e.style.boxShadow='none';
  })()`);
  const reference=(await call('Page.captureScreenshot',{format:'png'})).data;
  await evaluate(`__shadowProbe.nodes.forEach(([e,v])=>e.style.boxShadow=v)`);
  const shadow=(await call('Page.captureScreenshot',{format:'png'})).data;
  const samples=await evaluate(`(async()=>{
    const decode=async data=>{const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;const ctx=c.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,c.width,c.height);};
    const a=await decode(${JSON.stringify(reference)}),b=await decode(${JSON.stringify(shadow)}),scale=a.width/innerWidth;
    return __shadowProbe.points.map(p=>{const i=(Math.floor(p.y*scale)*a.width+Math.floor(p.x*scale))*4;return {d:p.d,darkening:Math.max(...[0,1,2].map(c=>a.data[i+c]-b.data[i+c]))};});
  })()`);
  console.log('Shadow fade pixels',samples);
  assert.ok(samples.find(p=>p.d===-1).darkening>2 && samples.find(p=>p.d===1).darkening>2,'Shadow is actually drawn above and below the photo');
  assert.ok(samples.find(p=>p.d===-26).darkening<2 && samples.find(p=>p.d===26).darkening<2,'Shadow fades away before the viewport edge');
  await capture(prefix+'-shadow');
  await evaluate(`(()=>{const p=__shadowProbe;p.map.style.visibility=p.mapVisibility;if(p.nav)p.nav.style.visibility=p.navVisibility;p.host.style.background=p.background;delete window.__shadowProbe;})()`);
}

async function verifyRimPixels({call,evaluate,capture,selector,id,prefix}) {
  // Isolate the existing rim against two photo luminances. Compare screenshots
  // with/without that rim at samples along the entire actual continuous path.
  // The legacy reference reinstates the previous circular CSS border under the
  // same mask. Chromium's 1px CSS border is not the native 1/3pt RN hairline;
  // this reference must not be reported as a physical iOS reproduction.
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true});
  await evaluate(`(() => {
    const card=${selector(id)}.parentElement, rim=card.lastElementChild;
    window.__rimProbe={card,rim,background:card.style.background,hidden:[...card.children].filter(e=>e!==rim).map(e=>[e,e.style.visibility])};
    for(const [e] of __rimProbe.hidden)e.style.visibility='hidden';
    const path=rim.querySelector('path'), length=path.getTotalLength(), matrix=path.getScreenCTM();
    __rimProbe.points=Array.from({length:Math.ceil(length/1.5)},(_,i)=>{
      const p=path.getPointAtLength(i*length/Math.ceil(length/1.5));
      return {x:matrix.a*p.x+matrix.c*p.y+matrix.e,y:matrix.b*p.x+matrix.d*p.y+matrix.f};
    });
    const legacy=document.createElement('span');
    Object.assign(legacy.style,{position:'absolute',inset:'0',pointerEvents:'none',boxSizing:'border-box',border:'1px solid rgba(255,255,255,.2)',borderRadius:getComputedStyle(card).borderRadius,clipPath:getComputedStyle(card).clipPath,visibility:'hidden'});
    card.append(legacy);__rimProbe.legacy=legacy;
  })()`);
  const frame=async()=> (await call('Page.captureScreenshot',{format:'png'})).data;
  for (const background of ['#303030','#c4c4c4']) {
    await evaluate(`__rimProbe.card.style.background=${JSON.stringify(background)};__rimProbe.rim.style.visibility='hidden';__rimProbe.legacy.style.visibility='hidden'`);
    const reference=await frame();
    const compare=async data=>evaluate(`(async()=>{
      const read=async data=>{const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);return ctx.getImageData(0,0,img.width,img.height);};
      const a=await read(${JSON.stringify(reference)}),b=await read(${JSON.stringify(data)}),scale=a.width/innerWidth;
      const differences=__rimProbe.points.map(p=>{let max=0;for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
        const x=Math.round(p.x*scale)+dx,y=Math.round(p.y*scale)+dy,i=(y*a.width+x)*4;
        for(let c=0;c<3;c++)max=Math.max(max,Math.abs(a.data[i+c]-b.data[i+c]));
      }return max;});
      return {samples:differences.length,missing:differences.filter(v=>v<2).length,min:Math.min(...differences)};
    })()`);
    await evaluate(`__rimProbe.legacy.style.visibility='visible'`);
    const legacy=await compare(await frame());
    await evaluate(`__rimProbe.legacy.style.visibility='hidden';__rimProbe.rim.style.visibility='visible'`);
    const fixed=await compare(await frame());
    console.log('Rim pixels',background,{legacy,fixed});
    assert.equal(fixed.missing,0,'The rim stays visible around the entire perimeter, including all eight corner joins');
    await capture(prefix+'-rim-'+(background==='#303030'?'dark':'bright'));
  }
  await evaluate(`(()=>{const p=__rimProbe;p.legacy.remove();p.card.style.background=p.background;p.rim.style.visibility='';for(const[e,v]of p.hidden)e.style.visibility=v;delete window.__rimProbe;})()`);
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
}
