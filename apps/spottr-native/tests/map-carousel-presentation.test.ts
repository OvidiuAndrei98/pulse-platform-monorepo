import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import React from 'react';
import ts from 'typescript';
import * as presentation from '@packages/app-core/events/map/carouselGestures';
import { createMapCarouselResponder } from '../src/map/mapCarouselResponder';

// Render the actual iOS JSX and resolve Animated interpolation at controlled
// progress. These fixtures verify layout/visual equivalence, not device FPS.
function render(progress: number, activeIndex = 1, width = 390, height = 160, reducedMotion = false) {
  class Scalar {
    constructor(readonly get: () => number) {}
    interpolate(config: { inputRange: number[]; outputRange: number[] }) {
      return new Scalar(() => {
        const x = this.get(), input = config.inputRange, output = config.outputRange;
        if (x <= input[0]!) return output[0]!;
        for (let i = 1; i < input.length; i++) {
          if (x <= input[i]!) return output[i-1]! + (output[i]! - output[i-1]!) * (x-input[i-1]!) / (input[i]!-input[i-1]!);
        }
        return output.at(-1)!;
      });
    }
    addListener() { return 'listener'; }
    removeListener() {}
    stopAnimation() {}
    setValue() {}
  }
  const number = (value: any): number => value instanceof Scalar ? value.get() : value;
  let valueIndex = 0;
  const animated = {
    Value: class extends Scalar { constructor(initial: number) { const p = valueIndex++ === 0 ? progress : initial; super(() => p); } },
    View: 'AnimatedView', createAnimatedComponent: (view: any) => view,
    multiply: (a: any, b: any) => new Scalar(() => number(a) * number(b)),
    subtract: (a: any, b: any) => new Scalar(() => number(a) - number(b)),
    add: (a: any, b: any) => new Scalar(() => number(a) + number(b)),
  };
  let stateIndex = 0;
  const fakeReact = { ...React, useEffect() {}, useLayoutEffect() {}, useMemo: (f: any) => f(),
    useRef: (v: any) => ({current:v}), useState: (v: any) => [stateIndex++ === 0 ? reducedMotion : typeof v === 'function' ? v() : v, () => {}] };
  const absoluteFill = { position:'absolute', left:0, top:0, right:0, bottom:0 };
  const deps: Record<string, any> = {
    react: {__esModule:true,default:fakeReact,...fakeReact},
    'react-native': { Animated:animated, AccessibilityInfo:{}, PanResponder:{create:(x: any)=>({panHandlers:x})},
      View:'View',Pressable:'Pressable', StyleSheet:{create:(x: any)=>x,absoluteFill,hairlineWidth:1/3}, useWindowDimensions:()=>({fontScale:1}) },
    '@packages/app-core/events/map/carouselGestures':presentation,
    './mapCarouselResponder':{createMapCarouselResponder},
    '../data/events':{formatDate:()=>'',isLive:()=>false}, '../data/useEventClock':{useEventClock:()=>0},
    '../usePreferences':{usePreferences:()=>({copy:(key: string)=>key,language:'en'})},
    '../ui/GlassSurface':{GlassSurface:'Glass',supportsLiquidGlass:true},
    '../navigation/TabBarSurfaceFallback':{TabBarSurfaceFallback:'Fallback'},
    './mapTransitionTrace':{nextMapTraceInstance:()=>0,traceMapTransitions:false,traceFlatMapSurface:false},
    'expo-image':{Image:'Image'}, 'expo-linear-gradient':{LinearGradient:'Gradient'},
    'lucide-react-native':{ChevronUp:'ChevronUp',Layers:'Layers'},
    '../ui/Text':{Text:'Text'}, '../ui/theme':{colors:{raised:'#242429'}}, '../ui/common':{EventImage:'Image'},
  };
  function load(file: string): any {
    const exports: Record<string, any> = {};
    const output = ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions:{jsx:ts.JsxEmit.React,module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022}}).outputText;
    runInNewContext(output, {exports, require(name: string) {
      if (name === './mapCarouselVisuals') return load(resolve(__dirname,'../src/map/mapCarouselVisuals.tsx'));
      if (deps[name]) return deps[name];
      throw new Error('Unexpected iOS dependency: '+name);
    }});
    return exports;
  }
  const component = load(resolve(__dirname,'../src/map/MapEventsCarouselIOS.tsx')).MapEventsCarouselIOS;
  const tree = component({events:['a','b','c'].map(id=>({id,title:id,startTime:'2026-12-10',locationName:'Test'})),
    activeIndex,width,height,bottom:94,insetLeft:0,insetRight:0,initiallyCollapsed:false,pinRevision:0,
    onCollapsed() {},onSelect() {},onOpen() {}});
  const entries: {node:any;parents:any[]}[] = [];
  function visit(node: any, parents: any[] = []) {
    if (Array.isArray(node)) { node.forEach(child=>visit(child,parents)); return; }
    if (!React.isValidElement(node)) return;
    entries.push({node,parents}); visit((node.props as any).children,[node,...parents]);
  }
  visit(tree);
  const get = (id: string) => {
    const found = entries.find(e=>e.node.props.testID === id);
    assert.ok(found,'Missing '+id); return found;
  };
  const style = (node: any): Record<string,any> => {
    const flatten = (s: any): any => Array.isArray(s) ? Object.assign({},...s.map(flatten)) : s || {};
    return flatten(node.props.style);
  };
  return {get,style,number};
}

test('iOS neighbor masks and artwork keep static layout throughout the morph', () => {
  for (const reduced of [false,true]) for (const p of [0,.2,.3,.46,.6,.8,1,1.016]) {
    const ui = render(p,1,390,160,reduced);
    for (const id of ['a','c']) {
      const {parents} = ui.get('map-event-card-'+id), mask = ui.style(parents[0]), shell = ui.style(parents[1]);
      assert.equal(typeof shell.width,'number','A neighbor must not resize its masked photo subtree on every frame');
      assert.equal(shell.width,330); assert.equal(shell.height,160); assert.equal(mask.borderRadius,21);
      const art = ui.style(ui.get('map-card-content-'+id).node);
      assert.equal(art.width,330); assert.equal(art.height,160);
      assert.equal(art.bottom,0); assert.equal(art.alignSelf,'center');
      assert.equal(art.transform,undefined,'Neighbor artwork needs no independent counter-scale');
      assert.equal(shell.borderCurve,'continuous');
    }
  }
});

test('first, middle and last cards retain the original neighbor contour, crop, placement and shadow', () => {
  for (const reduced of [false,true]) for (const [width,height] of [[390,160],[560,215]] as const) {
  const cardWidth = width-60, stride = cardWidth+10;
  for (const activeIndex of [0,1,2]) for (const p of [0,.2,.3,.46,.6,.8,1,1.008,1.016]) {
    const ui = render(p,activeIndex,width,height,reduced), expected = presentation.mapCardPresentation(p,cardWidth,height,148,44,reduced);
    for (const [index,id] of ['a','b','c'].entries()) {
      if (index === activeIndex) continue;
      const {parents} = ui.get('map-event-card-'+id), mask = ui.style(parents[0]), shell = ui.style(parents[1]), slot = ui.style(parents[2]);
      assert.ok(Array.isArray(shell.transform),'Neighbor geometry needs one uniform outer transform');
      const scale = ui.number(shell.transform[0].scale);
      assert.equal(slot.alignItems,'center'); assert.equal(shell.bottom,0);
      assert.ok(Math.abs(shell.width*scale - cardWidth*expected.scale)<1e-8);
      assert.ok(Math.abs(shell.height*scale - height*expected.scale)<1e-8);
      assert.ok(Math.abs(mask.borderRadius*scale - 21*expected.scale)<1e-8);
      assert.equal(shell.transformOrigin,'center bottom');
      const side = Math.sign(index-activeIndex), reveal = presentation.carouselNeighborReveal(p);
      assert.ok(Math.abs(ui.number(slot.transform[0].translateX) - ((index-activeIndex)*stride+side*(1-reveal)*26))<1e-8);
      const shadowEntry = ui.get('map-card-shadow-'+id), shadow = ui.style(shadowEntry.node);
      assert.equal(shadowEntry.parents[0],parents[2],'The shadow is a slot sibling, outside the scaled photo/mask');
      assert.ok(Math.abs(ui.number(shadow.width)-cardWidth*expected.scale)<1e-8);
      assert.ok(Math.abs(ui.number(shadow.height)-height*expected.scale)<1e-8);
      assert.equal(shadow.boxShadow,'0 4px 14px rgba(0,0,0,0.288)');
      assert.ok(Math.abs(ui.number(shadow.opacity)-expected.shadowOpacity)<1e-8);
    }
  }
  }
});
