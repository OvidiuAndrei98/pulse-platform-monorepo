import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { loadYoga } from 'yoga-layout/load';
import { pageLayout } from '../src/ui/pageLayout';
import { glassButtonStyles } from '../src/ui/glassButtonStyles';

test('Studio text capsules size from their label and icon instead of the icon square', () => {
  const { surface, control } = glassButtonStyles({
    minWidth: 105, minHeight: 34, flexShrink: 1, paddingHorizontal: 10, paddingVertical: 6, gap: 7,
  }, false, 'capsule');
  assert.equal(surface.minWidth, 105);
  assert.equal(surface.minHeight, 44);
  assert.equal(surface.flexShrink, 1);
  assert.equal(surface.width, undefined);
  assert.equal(surface.maxHeight, undefined);
  assert.equal(control.position, undefined);
  assert.equal(control.flexDirection, 'row');
  assert.equal(control.gap, 7);
  assert.equal(control.paddingHorizontal, 10);
  assert.equal(control.paddingVertical, 6);
});
const { modules } = require('../../pulse-app/scripts/helpers/qaHarness.cjs');

test('native glass stays circular in stretched rows, columns and full-width auth containers', async () => {
  const y = await loadYoga();
  for (const width of [320, 390, 430, 768]) for (const row of [false, true]) {
    for (const source of [
      { width: 40, height: 40, borderRadius: 20 },
      { width: 32, height: 32, borderRadius: 16, padding: 8 },
      { height: 48, minWidth: 48, borderRadius: 99, paddingHorizontal: 16 },
      { width: '100%' as const, height: 44, flex: 1, alignSelf: 'stretch' as const },
    ]) {
      const { surface, control } = glassButtonStyles(source, false);
      const root = y.Node.create(), material = y.Node.create(), button = y.Node.create();
      root.setWidth(width); root.setHeight(844);
      root.setFlexDirection(row ? y.FLEX_DIRECTION_ROW : y.FLEX_DIRECTION_COLUMN);
      root.setAlignItems(y.ALIGN_STRETCH);
      material.setWidth(surface.width as number); material.setHeight(surface.height as number);
      material.setMinWidth(surface.minWidth as number); material.setMinHeight(surface.minHeight as number);
      material.setMaxWidth(surface.maxWidth as number); material.setMaxHeight(surface.maxHeight as number);
      material.setFlexGrow(surface.flexGrow!); material.setFlexShrink(surface.flexShrink!);
      button.setPositionType(control.position === 'absolute' ? y.POSITION_TYPE_ABSOLUTE : y.POSITION_TYPE_RELATIVE);
      for (const [edge, key] of [[y.EDGE_LEFT, 'left'], [y.EDGE_RIGHT, 'right'], [y.EDGE_TOP, 'top'], [y.EDGE_BOTTOM, 'bottom']] as const)
        button.setPosition(edge, control[key] as number);
      material.insertChild(button, 0); root.insertChild(material, 0); root.calculateLayout(undefined, undefined, y.DIRECTION_LTR);
      const bounds = material.getComputedLayout(), hitArea = button.getComputedLayout();
      assert.equal(bounds.width, bounds.height, 'The material must never turn into an oval');
      assert.ok(bounds.width >= 44 && bounds.width <= 48, 'No expanding login/dashboard surface');
      assert.equal(surface.borderRadius, bounds.width / 2);
      assert.equal(hitArea.width, bounds.width, 'Entire visible circle is tappable');
      assert.equal(hitArea.height, bounds.height);
      root.freeRecursive();
    }
  }
});

test('disabled glass dims the icon without fading the native material or moving its geometry', () => {
  const style = { position: 'absolute' as const, top: 12, right: 12, height: 44 };
  const enabled = glassButtonStyles(style, false), disabled = glassButtonStyles(style, true);
  assert.deepEqual(disabled.surface, enabled.surface);
  assert.equal(disabled.surface.opacity, 1);
  assert.equal(disabled.surface.top, 12);
  assert.equal(disabled.surface.right, 12);
  assert.equal(disabled.control.opacity, 0.4);
});

test('Studio switches only the capsule material for reduced transparency', () => {
  for (const reduced of [true, false]) {
    const { StudioCapsule, RoundControl } = modules({
      react: {},
      'react-native': { Platform: { OS: 'ios' }, StyleSheet: { create: Object, flatten: Object } },
      'expo-linear-gradient': {},
      'expo-image': {},
      'react-native-svg': {},
      '@packages/app-core/navigation/continuousCornerPath': {},
      '../navigation/TabBar': {},
      'react-native-safe-area-context': {},
      'lucide-react-native': {},
      '@packages/app-core/studio/flow': {},
      '../usePreferences': {},
      '../ui/Logo': {},
      '../ui/Text': {},
      '../ui/GlassPressable': { GlassPressable: 'Glass' },
      '../ui/GlassPressableFallback': { GlassPressableFallback: 'Matte' },
      '../ui/useReducedTransparencyPreference': { useReducedTransparencyPreference: () => reduced },
      '../ui/pageLayout': { pageLayout },
      './flowTheme': { flowColors: {} },
    }).load(path.resolve(__dirname, '../src/studio/FlowControls.tsx'));
    const hit = () => {};
    const back = RoundControl({ icon: 'Back', label: 'Back', onPress: hit });
    assert.equal(back.props.style[1].width, 44);
    assert.equal(back.props.style[1].height, 44);
    for (const minHeight of [34, 40, 46, 58]) {
      const capsule = StudioCapsule({ style: { minHeight }, onPress: hit, children: 'Find a ticket' });
      assert.equal(capsule.type, reduced ? 'Matte' : 'Glass');
      assert.equal(capsule.props.glassShape, 'capsule');
      assert.equal(capsule.props.style.at(-1).minHeight, Math.max(minHeight, 44));
      assert.equal(capsule.props.onPress, hit);
      assert.equal(capsule.props.children, 'Find a ticket');
    }
  }
});

test('a shared Search morph can own pressing without disabling taps or changing other glass buttons', () => {
  const react = { forwardRef: (render: any) => (props: any) => render(props, null) };
  for (const native of [false, true]) {
    const { GlassPressable } = modules({
      react,
      'react-native': { Pressable: 'Pressable', StyleSheet: { flatten: (styles: any[]) => Object.assign({}, ...styles) } },
      expo: { requireOptionalNativeModule: () => native ? {} : null },
      'expo-glass-effect': { GlassView: 'NativeGlassView', isLiquidGlassAvailable: () => true, isGlassEffectAPIAvailable: () => true },
      './GlassPressableFallback': { GlassPressableFallback: 'Fallback' },
      './glassButtonStyles': { glassButtonStyles },
      './liquidGlassAppearance': { liquidGlassAppearance: { glassEffectStyle: 'regular', colorScheme: 'dark' } },
    }).load(path.resolve(__dirname, '../src/ui/GlassPressable.ios.tsx'));
    const onPress = () => {};
    for (const nativePressEffect of [undefined, false]) {
      const view = GlassPressable({ nativePressEffect, onPress, fallback: 'Pressable', style: { width: 44, height: 44 } });
      const control = native ? view.props.children : view;
      assert.equal(control.props.onPress, onPress, 'Optical deformation must not control touch input');
      assert.equal(control.props.nativePressEffect, undefined, 'Native-only configuration must not leak to Pressable');
      if (native) {
        assert.equal(view.props.isInteractive, nativePressEffect !== false);
        assert.equal(view.props.pointerEvents, 'auto');
        assert.equal(view.props.glassEffectStyle, 'regular');
      } else assert.equal(view.props.fallback, 'Pressable', 'The shared morph also owns the older-iOS press response');
    }
  }
});

test('morph visibility keeps UIKit ancestors opaque, leaves press-halo room and passes blank touches through', () => {
  const { MorphVisibility } = modules({
    react: {},
    'react-native': { View: 'View', StyleSheet: { create: (style: unknown) => style } },
    '@react-native-masked-view/masked-view': { default: 'MaskedView' },
    'react-native-reanimated': { default: { View: 'AnimatedView' } },
  }).load(path.resolve(__dirname, '../src/screens/MorphVisibility.ios.tsx'));
  const opacityStyle = { opacity: 0 }, children = { type: 'GlassSurface' };
  const root = MorphVisibility({ pointerEvents: 'box-none', opacityStyle, children });
  const compositor = root.props.children, content = compositor.props.children;
  assert.equal(root.props.opacity, undefined, 'No alpha fade on a glass ancestor');
  assert.equal(compositor.props.pointerEvents, 'box-none');
  assert.equal(content.props.pointerEvents, 'box-none', 'An empty material stage cannot block other toolbar buttons');
  assert.ok(['top', 'right', 'bottom', 'left'].every(edge => compositor.props.style[edge] === -8), 'The native press halo must not be cut at the capsule bounds');
  assert.equal(compositor.props.maskElement.props.style[1], opacityStyle, 'Only the independent mask fades');
  assert.equal(content.props.children, children);
});
