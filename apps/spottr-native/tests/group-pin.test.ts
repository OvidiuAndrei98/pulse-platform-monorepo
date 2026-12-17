import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

const {hooks,modules}=require('../../pulse-app/scripts/helpers/qaHarness.cjs');

// Check the hierarchy passed to Expo's native material. Rendering the actual
// UIKit deformation still requires a supported iPhone.
function fixture(reduced=false) {
  const h=hooks();
  let focused=true,opens=0;
  class Value { getTranslateTransform(){return []} stopAnimation(){} setValue(){} }
  const {GroupPin}=modules({
    react:h.react,
    'react-native':{
      View:'View',Pressable:'Pressable',Platform:{OS:'ios',select:()=>({})},
      StyleSheet:{create:(s:unknown)=>s},Animated:{Value,ValueXY:Value,timing:()=>({start(){}})},
    },
    'react-native-svg':{},
    '@react-navigation/native':{useIsFocused:()=>focused},
    '../ui/GlassSurface':{supportsLiquidGlass:true},
    '../ui/useReducedMotionPreference':{useReducedMotionPreference:()=>reduced},
    './useChatMatte':{useChatMatte:()=>false},
    './GroupGlassControls':{GroupControlSurface:'Material'},
  }).load(path.resolve(__dirname,'../src/groups/GroupPin.tsx'));
  const children=['covers','name','subtitle','vote','chevron'];
  const surface=h.render(()=>GroupPin({children,label:'Vote',onPress:()=>opens++}));
  const target=surface.props.children;
  return {surface,target,children,opens:()=>opens,blur:()=>{focused=false;h.render()},unmount:()=>h.unmount()};
}

const touch=(x:number)=>({nativeEvent:{pageX:x,pageY:50,locationX:x,locationY:30}});

test('the glass contains the one hit target and all pin content without a second motion layer',()=>{
  const {surface,target,children,opens}=fixture();
  assert.equal(surface.type,'Material');
  assert.equal(surface.props.interactive,false);
  assert.equal(target.type,'Pressable');
  assert.equal(target.props.accessibilityRole,'button');
  const content=target.props.children.filter(Boolean);
  assert.equal(content.length,2);
  assert.equal(content[0].props.pointerEvents,'none');
  assert.equal(content[1].props.children,children);
  target.props.onPressIn(touch(10));
  target.props.onPressMove(touch(13));
  assert.equal(opens(),0);
  target.props.onPressOut();
  target.props.onPress();
  target.props.onPress();
  assert.equal(opens(),1);
  assert.equal(fixture(true).surface.props.interactive,false);
});

test('a drag, touch interruption, loss of focus or unmount cancels the pending tap',()=>{
  for(const reason of ['drag','cancel','blur','unmount']){
    const pin=fixture(), {props}=pin.target;
    props.onPressIn(touch(12));
    if(reason==='drag')props.onPressMove(touch(52));
    if(reason==='cancel')props.onTouchCancel();
    if(reason==='blur')pin.blur();
    if(reason==='unmount')pin.unmount();
    props.onPressOut();
    props.onPress();
    assert.equal(pin.opens(),0,reason);
  }
});

