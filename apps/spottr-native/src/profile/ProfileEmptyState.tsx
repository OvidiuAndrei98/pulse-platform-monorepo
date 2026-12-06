import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ArrowUpRight, type LucideIcon } from 'lucide-react-native';
import { MotionPressable } from '../ui/MotionPressable';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';
import { usePreferences } from '../usePreferences';

export function ProfileEmptyState({ icon: Icon, title, detail, onExplore, testID }: {
  icon: LucideIcon; title: string; detail?:string; onExplore: () => void; testID: string;
}) {
  const { copy } = usePreferences('copy');
  return <View testID={testID} style={s.panel}>
    <View style={{ width: 32, alignItems: 'center', paddingTop: 3 }}><Icon size={23} color={colors.muted} /></View>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={detail?s.heading:s.detail}>{title}</Text>
      {!!detail&&<Text style={s.detail}>{detail}</Text>}
      <MotionPressable testID={`${testID}-explore`} accessibilityRole="button" onPress={onExplore} style={s.action}>
        <Text style={{ color: colors.accent, fontSize: 13, fontWeight: '600' }}>{copy('userProfile.discoverEvents')}</Text>
        <ArrowUpRight size={15} color={colors.accent} />
      </MotionPressable>
    </View>
  </View>;
}
const s = StyleSheet.create({
  panel: { padding: 16, paddingBottom: 8, borderRadius: 26, borderCurve:'continuous',backgroundColor: colors.profilePanel, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  heading:{color:colors.text,fontSize:16,fontWeight:'600',lineHeight:22,marginBottom:4},detail:{color:colors.muted,fontSize:13,lineHeight:20},
  action: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
});
