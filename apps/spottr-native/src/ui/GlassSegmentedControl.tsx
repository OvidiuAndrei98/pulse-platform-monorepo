import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GlassSurface } from './GlassSurface';
import { CapsuleSwitchTrack, type CapsuleSwitchOption } from './CapsuleSwitchTrack';
import { Text } from './Text';
import { colors } from './theme';

/** One shared capsule, gesture handling and UI-thread spring for segmented switches. */
export function GlassSegmentedControl<T extends string>({ value, onChange, options, disabled = false, compact = false, role = 'button', testID, indicatorTestID, style, pressableTaps }: {
  value: T; onChange: (value: T) => void;
  pressableTaps?: boolean;
  options: Array<Omit<CapsuleSwitchOption<T>, 'content'> & { content?: React.ReactNode }>;
  disabled?: boolean; compact?: boolean; role?: 'button' | 'tab'; testID?: string; indicatorTestID?: string; style?: StyleProp<ViewStyle>;
}) {
  const track = <CapsuleSwitchTrack value={value} onChange={onChange} height={compact ? 44 : 36}
    indicatorInsetY={compact ? 7 : 0} disabled={disabled} role={role} indicatorTestID={indicatorTestID} pressableTaps={pressableTaps}
    options={options.map(option => ({ ...option, content: option.content ?? <Text numberOfLines={1} adjustsFontSizeToFit={compact}
      style={[s.label, value === option.value && { color: colors.text }]}>{option.label}</Text> }))}/>;
  // Keep the entire 44 pt gesture surface outside the smaller visual mask.
  if (compact) return <View style={[s.compact, style]}>
    <GlassSurface pointerEvents="none" testID={testID} style={[s.surface, s.compactGlass]}>
      <View style={s.border}/>
    </GlassSurface>
    {track}
  </View>;
  return <GlassSurface testID={testID} style={[s.surface, style]}>
    <View pointerEvents="box-none" style={s.mask}>
      <View style={s.track} pointerEvents={disabled ? 'none' : 'auto'} aria-hidden={disabled} accessibilityElementsHidden={disabled} importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'}>
        {track}
      </View>
    </View>
    <View pointerEvents="none" style={s.border}/>
  </GlassSurface>;
}
const s = StyleSheet.create({
  surface: { height: 44, borderRadius: 22, backgroundColor: '#121418ed', flexShrink: 0 },
  compact: { height: 44, paddingHorizontal: 3, flexShrink: 0 },
  compactGlass: { position: 'absolute', left: 0, right: 0, top: 4, height: 36, borderRadius: 18 },
  mask: { ...StyleSheet.absoluteFill, borderRadius: 22, overflow: 'hidden' },
  border: { ...StyleSheet.absoluteFill, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: '#ffffff1a' },
  track: { position: 'absolute', left: 4, right: 4, top: 4, height: 36, flexDirection: 'row' },
  label: { color: colors.muted, fontSize: 12, fontWeight: '600' },
});
