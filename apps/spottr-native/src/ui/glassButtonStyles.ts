import type { ViewStyle } from 'react-native';

// Keep the merge threshold below the 8pt resting gap. The glass surfaces can
// connect when UIKit expands the pressed circle toward its neighbor.
export const glassButtonGroupSpacing = 6;
export const glassButtonGroupStyle: ViewStyle = {
  flexDirection: 'row', alignItems: 'center', gap: 8,
  overflow: 'visible',
};

export function glassButtonStyles(style: ViewStyle, disabled: boolean, shape: 'icon' | 'capsule' = 'icon') {
  // Keep the label in normal layout so it sizes the native glass and the entire
  // capsule (including the insets) remains tappable when text scales.
  if (shape === 'capsule') {
    const { gap, padding, paddingVertical, paddingHorizontal, opacity, ...outer } = style;
    const minHeight = Math.max(44, typeof style.minHeight === 'number' ? style.minHeight : 0);
    const surface: ViewStyle = {
      ...outer, minHeight, borderRadius: 999, flexDirection: 'column', alignItems: 'stretch',
      backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0,
    };
    const control: ViewStyle = {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexGrow: 1,
      minHeight, padding, paddingVertical, paddingHorizontal, gap, borderRadius: 999,
      opacity: disabled ? 0.4 : opacity ?? 1,
    };
    return { surface, control };
  }
  // Icon chrome stays a bounded circle, independent of parent flex.
  const size = Math.max(44, typeof style.height === 'number' ? style.height : 44);
  const surface: ViewStyle = {
    alignSelf: 'flex-start',
    ...style,
    width: size, height: size, minWidth: size, minHeight: size,
    maxWidth: size, maxHeight: size, flex: undefined, flexBasis: 'auto', flexGrow: 0, flexShrink: 0,
    borderRadius: size / 2,
    borderTopLeftRadius: size / 2, borderTopRightRadius: size / 2,
    borderBottomLeftRadius: size / 2, borderBottomRightRadius: size / 2,
    backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0,
    borderTopWidth: 0, borderBottomWidth: 0, borderLeftWidth: 0, borderRightWidth: 0,
    boxShadow: 'none', shadowOpacity: 0, elevation: 0, overflow: 'visible', opacity: 1,
    padding: 0, paddingVertical: 0, paddingHorizontal: 0, paddingTop: 0,
    paddingBottom: 0, paddingLeft: 0, paddingRight: 0, paddingStart: 0, paddingEnd: 0,
  };
  const control: ViewStyle = {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0,
    alignItems: 'center', justifyContent: 'center',
    borderRadius: surface.borderRadius,
    opacity: disabled ? 0.4 : style.opacity ?? 1,
  };
  return { surface, control };
}
