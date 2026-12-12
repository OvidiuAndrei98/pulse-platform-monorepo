const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {withBrowser}=require('./browser-harness.cjs');
const dist=path.resolve(__dirname,'../../../.dev/map-marker-browser');fs.mkdirSync(dist,{recursive:true});
fs.copyFileSync(path.resolve(__dirname,'../src/map/webview/event-map.html'),path.join(dist,'map.html'));process.env.SPOTTR_WEB_DIST=dist;

withBrowser(async({base,call,evaluate,until,capture,delay,errors})=>{
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`
    window.messages=[];window.ReactNativeWebView={postMessage:raw=>messages.push(JSON.parse(raw))};
    window.setMap=patch=>{Object.assign(window.state,patch);window.postMessage(JSON.stringify(state),'*');};
    window.pin=id=>document.querySelector('[data-testid="map-pin-'+id+'"]');
    window.disk=n=>document.querySelector('[data-testid="map-cluster-'+n+'"]');
    window.tip=id=>{const svg=pin(id).querySelector('.spottr-ios-pin-body');const p=new DOMPoint(16,32.5).matrixTransform(svg.getScreenCTM());return{x:p.x,y:p.y};};
  `});
  await call('Page.navigate',{url:base+'/map.html'});await until('messages.some(message=>message.type==="ready")');
  const normal=(id,latitude,longitude)=>({id,title:'Event '+id,latitude,longitude,status:'published',live:false,startTime:'2099-12-09T20:00:00Z',endTime:'2099-12-10T03:00:00Z'});
  const live=(id,lat,lon)=>({...normal(id,lat,lon),live:true,startTime:'2020-01-01T20:00:00Z'});
  const events=[normal('normal',44.4323,26.1058),live('live',44.4323,26.1068),live('selected',44.4331,26.1063),live('mixed-a',44.4316,26.1056),normal('mixed-b',44.4316,26.1056),normal('static-a',44.4316,26.1070),normal('static-b',44.4316,26.1070)];
  const state={events,center:{latitude:44.4323,longitude:26.1063},zoom:17.5,selected:'selected',location:null,focus:null,iosEventPins:true,pinMotionActive:true,attributionBottom:10,reducedMotion:true,label:'Events map',clusterLabel:'{count} events',clusterLiveLabel:'{count} events, {liveCount} live'};
  await evaluate(`window.state=${JSON.stringify(state)};setMap({})`);
  await until('pin("normal") && pin("selected")');
  assert.equal(await evaluate('document.querySelectorAll(".spottr-ios-pin-stack-back").length'),0);
  for(const id of ['mixed-a','mixed-b','static-a','static-b'])assert.ok(await evaluate('!!pin('+JSON.stringify(id)+')'));
  assert.equal(await evaluate('!!pin("normal").querySelector(".spottr-map-live-badge")'),false);
  assert.equal(await evaluate('pin("live").querySelector(".spottr-map-live-badge").textContent'),'LIVE');
  assert.equal(await evaluate('!!pin("selected").querySelector(".spottr-ios-pin-outline")'),true);
  assert.equal(await evaluate('pin("mixed-a").dataset.eventId'),'mixed-a');
  assert.equal(await evaluate('pin("mixed-b").dataset.live'),'false');
  assert.equal(await evaluate('pin("mixed-a").querySelector(".spottr-map-live-badge").textContent'),'LIVE');
  assert.equal(await evaluate('pin("static-a").textContent'),'');
  assert.equal(await evaluate('!!document.querySelector(".spottr-map-venue-count,.spottr-map-cluster")'),false);
  const geometry=await evaluate('(()=>{const badge=pin("live").querySelector(".spottr-map-live-badge").getBoundingClientRect(),body=pin("live").querySelector(".spottr-ios-pin-body").getBoundingClientRect();return{center:Math.abs(badge.left+badge.width/2-body.left-body.width/2),above:badge.bottom<body.top+6};})()');
  assert.ok(geometry.center<1&&geometry.above,'LIVE remains centered above the original artwork');
  await capture('map-live-family-mobile');
  const before=await evaluate('tip("live")');
  const badge=await evaluate('(()=>{const r=pin("live").querySelector(".spottr-map-live-badge").getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',...badge,button:'left',clickCount:1});await call('Input.dispatchMouseEvent',{type:'mouseReleased',...badge,button:'left',clickCount:1});
  await until('messages.some(message=>message.type==="select"&&message.id==="live")');
  await evaluate('window.liveNode=pin("live");setMap({selected:"live"})');await until('pin("live").dataset.selected==="true"');
  const after=await evaluate('tip("live")');assert.ok(Math.hypot(after.x-before.x,after.y-before.y)<.05,'Selection keeps the same geographical tip');
  await evaluate('setMap({selected:"normal"})');await until('pin("normal").dataset.selected==="true"');
  assert.equal(await evaluate('pin("live")===window.liveNode'),true);
  assert.equal(await evaluate('pin("live").querySelector(".spottr-map-live-badge").textContent'),'LIVE');
  const anchor={latitude:44.4323,longitude:26.1063};
  const many=Array.from({length:107},(_,i)=>(i<53?live:normal)('large-'+i,anchor.latitude,anchor.longitude));
  await evaluate(`setMap({events:${JSON.stringify(many)},zoom:15,selected:'large-106'})`);
  await until('disk(107)');
  assert.match(await evaluate('disk(107).getAttribute("aria-label")'),/107 events, 53 live/);
  assert.equal(await evaluate('disk(107).dataset.selected'),'true');
  await evaluate('messages.length=0;disk(107).click()');
  await until('messages.some(msg=>msg.type==="group" && msg.frontId==="large-106")');
  assert.deepEqual(await evaluate('messages.find(msg=>msg.type==="group").ids.sort()'),many.map(e=>e.id).sort());
  assert.equal(await evaluate('Number(document.querySelector("#map").dataset.zoom)'),15);
  for(const n of [3,4,8]){
    const rows=Array.from({length:n},(_,i)=>(i%2===0?live:normal)('party-'+i,anchor.latitude,anchor.longitude));
    const ids=rows.map(e=>e.id);
    if(n===8) await call('Emulation.setDeviceMetricsOverride',{width:560,height:900,deviceScaleFactor:1,mobile:true});
    await evaluate(`setMap({events:${JSON.stringify(rows)},zoom:${n===8?20:19},selected:null})`);
    await until(`${JSON.stringify(ids)}.every(id=>pin(id))`);
    for(const id of ids){
      const xy=await evaluate(`(()=>{const r=pin('${id}').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
      await call('Input.dispatchMouseEvent',{type:'mousePressed',...xy,button:'left',clickCount:1});
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',...xy,button:'left',clickCount:1});
      await until(`messages.filter(msg=>msg.type==="group").at(-1)?.frontId==='${id}'`);
    }
    if(n===8) await capture('map-v6-eight-events');
  }
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await evaluate('setMap({events:[],location:null})');await until('!document.querySelector(".spottr-map-pin,.spottr-map-cluster")');
  const spaced=[normal('left',44.4323,26.10444),normal('right',44.4323,26.10816)];
  await evaluate(`setMap({events:${JSON.stringify(spaced)},zoom:14.013,selected:null,obstacles:[]})`);
  for(const zoom of [14.013,13.984,13.7]){
    await evaluate(`setMap({zoom:${zoom}})`);
    await until(`Math.abs(Number(document.getElementById('map').dataset.zoom)-${zoom})<.001 && pin('left') && pin('right')`);
    const metrics=await evaluate(`(()=>{
      const body=id=>pin(id).querySelector('.spottr-ios-pin-body path').getBoundingClientRect();
      const a=body('left'),b=body('right');return {gap:(b.left-a.right)/a.width,pinWidth:a.width,gapPx:b.left-a.right,target:pin('left').getBoundingClientRect().width};
    })()`);
    if(zoom>13.9)assert.ok(metrics.gap>2.65 && metrics.gap<3.2,'Reference gap of approximately three painted pin widths');
    console.log('Projected pin geometry',{zoom,...metrics});
    assert.equal(metrics.target,44);
    assert.equal(await evaluate('!!document.querySelector(".spottr-map-cluster")'),false);
    for(const id of ['left','right']){
      const point=await evaluate(`(()=>{const r=pin('${id}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
      assert.equal(await evaluate('messages.filter(msg=>msg.type==="select").at(-1)?.id'),id);
    }
    if(zoom===14.013)await capture('map-separate-reference-gap');
  }
  await evaluate('setMap({zoom:12.45})');
  await until('document.querySelector(".spottr-map-cluster-count")?.textContent==="2"');
  await evaluate('setMap({zoom:13.12})');
  await until('pin("left") && pin("right")');
  // Match the source video's two diagonal center vectors at the rendered symbol
  // scale (a 28px path in the video is 22.13 CSS pixels in this renderer).
  for(const videoDx of [88,87]){
    const center={latitude:44.4323,longitude:26.1063}, scale=22.13/28;
    const dx=videoDx*scale,dy=72*scale,world=512*2**14/360;
    const halfLon=dx/(2*world);
    const halfLat=dy*Math.cos(center.latitude*Math.PI/180)/(2*world*Math.cos(Math.PI/4));
    const diagonal=[normal('diag-a',center.latitude-halfLat,center.longitude-halfLon),normal('diag-b',center.latitude+halfLat,center.longitude+halfLon)];
    await evaluate(`setMap({events:${JSON.stringify(diagonal)},zoom:14,selected:null})`);
    await until('pin("diag-a") && pin("diag-b") && Number(document.querySelector("#map").dataset.zoom)===14');
    const points=await evaluate(`['diag-a','diag-b'].map(id=>{const r=pin(id).querySelector('path').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})`);
    const x=points[1].x-points[0].x,y=points[1].y-points[0].y;
    console.log('Reconstructed video diagonal in logical pixels',{videoDx,x,y});
    assert.ok(Math.abs(x-dx)<2 && Math.abs(y+dy)<2,'Both axes match the projected reference');
    for(let i=0;i<points.length;i++){
      await call('Input.dispatchMouseEvent',{type:'mousePressed',...points[i],button:'left',clickCount:1});
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',...points[i],button:'left',clickCount:1});
      assert.equal(await evaluate('messages.filter(msg=>msg.type==="select").at(-1)?.id'),diagonal[i].id);
    }
    if(videoDx===88)await capture('map-separate-reference-diagonal');
  }
  const moving=[normal('a',44.4323,26.10606),normal('b',44.4323,26.10654),
    normal('ref-left',44.4323,26.0983),normal('ref-right',44.4323,26.1143)];
  await evaluate(`setMap({events:${JSON.stringify(moving)},zoom:15,selected:'a',reducedMotion:true})`);
  await until('disk(2) && pin("ref-left") && Number(document.querySelector("#map").dataset.zoom)===15');
  await evaluate('setMap({reducedMotion:false})');
  assert.equal(await evaluate('disk(2).dataset.selected'),'true');
  await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const origin=await evaluate(`(()=>{const el=disk(2),r=el.querySelector('.spottr-map-cluster-body').getBoundingClientRect();
    const x=r.left+r.width/2,y=r.top+r.height/2;
    return {x,y,onMarker:[x-17,x+17].every(px=>el.contains(document.elementFromPoint(px,y)))};})()`);
  assert.ok(origin.onMarker,'Both touches begin on the cluster');
  const fingers=r=>[{id:1,x:origin.x-r,y:origin.y},{id:2,x:origin.x+r,y:origin.y}];
  await evaluate(`window.pinchSamples=[];window.pinchActive=true;
    window.readPose=()=>{
      const center=el=>{const r=el.getBoundingClientRect();return r.left+r.width/2;};
      const elem=id=>document.querySelector('[data-event-id="'+id+'"]');
      const a=elem('a'),b=elem('b'),left=elem('ref-left'),right=elem('ref-right');
      const expected=left && right && (center(right)-center(left))*.00048/.016;
      const circle=document.querySelector('.spottr-map-cluster');
      const alpha=el=>el?Number(getComputedStyle(el).opacity):0;
      return {t:performance.now(),fraction:a&&b&&expected?(center(b)-center(a))/expected:0,
        pins:!!pin('a') && !!pin('b'),cluster:!!disk(2),pairExists:!!a && !!b,
        clusterOpacity:alpha(circle), pinOpacity:Math.max(alpha(a),alpha(b)),
        wholeCluster:!circle || (alpha(circle.querySelector('.spottr-map-cluster-body'))===1 &&
          alpha(circle.querySelector('.spottr-map-cluster-count'))===1),
        ghostClickable:[...document.querySelectorAll('button[aria-hidden=true]')].some(n=>
          getComputedStyle(n).pointerEvents!=='none'||n.tabIndex!==-1)};
    };
    requestAnimationFrame(function tick(){pinchSamples.push(readPose());if(pinchActive)requestAnimationFrame(tick);});`);
  const touchRadius=async radius=>call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:fingers(radius)});
  await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:fingers(17)});
  // Slowly cross the split threshold. No more touch/camera updates are sent during the hold.
  let splitAt;
  for(let r=18;r<=64;r++){
    await touchRadius(r);await delay(12);
    if(await evaluate('readPose().pairExists')){splitAt=r;break;}
  }
  assert.ok(splitAt,'The real two-finger gesture starts the split before release');
  // Measure inside Chrome. Polling over the DevTools transport includes host
  // load and can add hundreds of milliseconds after the frame was painted.
  const {holding,settled,frameGap}=await evaluate(`new Promise((resolve,reject)=>{
    const holding=readPose();let last=holding.t,frameGap=0;
    function tick(){
      const pose=readPose();
      frameGap=Math.max(frameGap,pose.t-last);last=pose.t;
      if(pose.pins && pose.fraction>.98){resolve({holding,settled:pose,frameGap});return;}
      if(pose.t-holding.t>260+2*frameGap){reject(Error('Held pinch remains unfinished across painted frames'));return;}
      requestAnimationFrame(tick);
    }
    tick();
  })`);
  assert.ok(settled.t-holding.t<=260+2*frameGap,'A held pinch settles in its short temporal window plus host frame scheduling');
  assert.equal(await evaluate('pin("a").dataset.selected'),'true');
  await capture('map-v6-held-pinch');
  // Reverse a merge while it is under way. Sample the painted origins and
  // active owner every rAF while geographic control pins follow the camera.
  await evaluate('window.beforeReversal=pinchSamples.length');
  let mergeAt;
  for(let r=splitAt;r>=8;r--){
    await touchRadius(r);
    const pose=await evaluate('readPose()');
    if(pose.fraction<.99){mergeAt=r;break;}
  }
  assert.ok(mergeAt,'The closing gesture starts moving the individual pins');
  const reverseStart=await evaluate('readPose()');
  await touchRadius(splitAt+8);
  await until('readPose().pins && readPose().fraction>.98');
  await evaluate('window.afterReversal=pinchSamples.length');
  const reversal=await evaluate('pinchSamples.slice(beforeReversal,afterReversal)');
  assert.ok(reversal.some(p=>p.fraction>.01 && p.fraction<.98),'The reversed geographic handoff contains partially travelled frames');
  assert.ok(reversal.every(p=>!p.ghostClickable),'Exiting symbols cannot own hit targets or keyboard focus');
  const travel=await evaluate('pinchSamples');
  assert.ok(travel.every(p=>Number(p.pins)+Number(p.cluster)===1),'One accessible branch owns each frame');
  assert.ok(travel.every(p=>p.wholeCluster),'Disc and count never change opacity separately');
  assert.ok(travel.every(p=>p.pinOpacity>.3 || p.clusterOpacity>.3),'Visible representation through the handoff');
  assert.ok(travel.every(p=>p.pinOpacity<.22 || p.clusterOpacity<.85),'Cluster count never dominates overlapping visible pins');
  assert.ok(travel.some(p=>p.fraction>.05&&p.fraction<.95),'Children paint at intermediate geographic positions');
  console.log('Held pinch and midflight reversal in Chrome', {splitRadius:splitAt,atHold:holding.fraction,
    settleMs:Math.round(settled.t-holding.t),mergeRadius:mergeAt,atReversal:reverseStart.fraction,intermediateFrames:reversal.length});
  for(let r=splitAt+7;r>=8;r-=2)await touchRadius(r);
  await until('disk(2) && !document.querySelector("[data-event-id=a]")');
  await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await evaluate('pinchActive=false');
  await until('!document.querySelector("button[aria-hidden=true]")');
  await require('./browser-map-marker-handoff.cjs')({call,evaluate,until,delay,normal});
  const ending={...live('boundary',44.4323,26.1063),endTime:new Date(Date.now()+1800).toISOString()};
  await evaluate(`setMap({events:[${JSON.stringify(ending)}],zoom:14,selected:null})`);
  await until('pin("boundary")?.dataset.live==="true"');await until('pin("boundary")?.dataset.live==="false"',5000);
  const starting={...normal('boundary',44.4323,26.1063),startTime:new Date(Date.now()+800).toISOString(),endTime:new Date(Date.now()+6000).toISOString()};
  await evaluate(`window.boundaryNode=pin('boundary');setMap({events:[${JSON.stringify(starting)}]})`);
  await until('pin("boundary")?.dataset.live==="true"',4000);assert.ok(await evaluate('pin("boundary")===window.boundaryNode'));
  await evaluate('setMap({reducedMotion:false})');await until('pin("boundary").getAnimations({subtree:true}).some(animation=>animation.playState==="running")');
  await evaluate('setMap({pinMotionActive:false})');
  assert.ok(await evaluate('pin("boundary").getAnimations({subtree:true}).every(animation=>animation.playState!=="running")'));
  assert.equal(await evaluate('pin("boundary").querySelector(".spottr-map-live-badge").textContent'),'LIVE');
  await call('Emulation.setTouchEmulationEnabled',{enabled:false});
  await call('Emulation.setDeviceMetricsOverride',{width:430,height:890,deviceScaleFactor:2,mobile:true});
  const scaled=[live('left',44.4323,26.10444),spaced[1]];
  await evaluate(`document.documentElement.style.fontSize='24px';setMap({events:${JSON.stringify(scaled)},location:${JSON.stringify({latitude:44.4323,longitude:26.10444})},zoom:15,selected:'left',reducedMotion:true})`);
  await until('pin("left") && pin("right") && document.querySelector(".spottr-map-location") && Number(document.querySelector("#map").dataset.zoom)===15');
  assert.equal(await evaluate(`parseFloat(getComputedStyle(pin('left').querySelector('.spottr-map-live-badge')).fontSize)`),16.5);
  const errorToLocation=()=>evaluate(`(()=>{
    const p=tip('left'),dot=document.querySelector('.spottr-map-location').getBoundingClientRect();
    return Math.hypot(p.x-dot.left-dot.width/2,p.y-dot.top-dot.height/2);
  })()`);
  assert.ok(await errorToLocation()<1.25,'Real tip and GPS point align with increased text size and DPR 2');
  const pitch=await evaluate('Number(document.querySelector("#map").dataset.pitch)');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:200,y:300,button:'right',buttons:2,clickCount:1});
  for(let i=1;i<=8;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:200+i*6,y:300-i*5,button:'right',buttons:2});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:248,y:260,button:'right',clickCount:1});
  await until(`Math.abs(Number(document.querySelector("#map").dataset.pitch)-${pitch})>1`);
  assert.ok(await errorToLocation()<1.25,'Rotation and pitch preserve the exact selected tip at its geographic location');
  assert.equal(await evaluate('pin("left").dataset.selected'),'true');
  assert.deepEqual(errors,[]);
  await call('Page.navigate',{url:'about:blank'});
  await until("location.href === 'about:blank' && document.readyState === 'complete'");
  console.log('PASS grounded per-event taps, selected tip including pitch/DPR; 107-event local fallback; source diagonal collisions; two-finger held/reversed transitions; interactive ownership and timed LIVE boundaries');
}).catch(error=>{console.error(error);process.exitCode=1;});
