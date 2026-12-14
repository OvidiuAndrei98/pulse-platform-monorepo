import { usePageInsets } from '../ui/usePageInsets';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { usePreferences } from '../usePreferences';
import { ActionIcon } from '../ui/ActionIcon';
import { GlassPressable } from '../ui/GlassPressable';
import { Text } from '../ui/Text';
import { colors } from '../ui/theme';

export function AccountHeader({title, subtitle, onBack, action}: {title:string;subtitle?:string;onBack:()=>void;action?:React.ReactNode}) {
  const {copy}=usePreferences('copy');
  const page = usePageInsets();
  return <View style={[s.header, { paddingHorizontal: page.gutter }]}>
    <GlassPressable testID="account-back" accessibilityRole="button" accessibilityLabel={copy('common.back')} onPress={onBack} style={s.back}>
      <ActionIcon name="back" size={20} color={colors.text}/>
    </GlassPressable>
    <View style={s.copy}>
      <Text accessibilityRole="header" style={s.title}>{title}</Text>
      {!!subtitle&&<Text style={s.subtitle}>{subtitle}</Text>}
    </View>
    {action}
  </View>;
}
const s=StyleSheet.create({
  header:{width:'100%',maxWidth:760,alignSelf:'center',flexDirection:'row',alignItems:'center',gap:12,minHeight:44},
  back:{width:44,height:44,borderRadius:22,backgroundColor:colors.surface,alignItems:'center',justifyContent:'center',flexShrink:0},
  copy:{flex:1,minWidth:0,gap:3},title:{color:colors.text,fontSize:23,fontWeight:'700',letterSpacing:-.5},subtitle:{color:colors.muted,fontSize:13,lineHeight:18},
});
