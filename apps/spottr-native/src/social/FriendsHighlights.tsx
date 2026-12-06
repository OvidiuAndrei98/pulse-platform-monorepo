import React from 'react';
import {StyleSheet,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {ArrowRight,CalendarDays,ChevronRight,X} from 'lucide-react-native';
import Svg,{Circle,Path} from 'react-native-svg';
import type {FriendsOuting} from '@packages/app-core/social/friendsOutings';
import {friendsOutingPresentation} from '@packages/app-core/social/groupPresentation';
import {usePreferences} from '../usePreferences';
import {OutingPressable} from '../outings/OutingPrimitives';
import {ActionButton} from '../ui/ActionButton';
import {EventImage} from '../ui/common';
import {Text} from '../ui/Text';
import {colors,tokens} from '../ui/theme';
import {SocialPhoto} from './components';

export function OutingHighlight({item,actor,open,compact=false}:{item:FriendsOuting;actor:string;open:()=>void;compact?:boolean}){
  const {copy,language}=usePreferences('copy'),content=friendsOutingPresentation(item,actor,language,copy);
  const photo=!compact&&!!item.destination?.imageUrl;
  const live=item.stage==='ongoing';
  return <OutingPressable static testID={compact?'friends-outing-'+item.outingId:'friends-next-outing-card'}
    accessibilityRole="button" accessibilityLabel={[live?copy('friendsHub.happening'):'',content.title,content.date,content.group].filter(Boolean).join(', ')}
    onPress={open} style={[s.card,!compact&&!!item.destination&&s.chosen,photo&&s.hero,compact&&s.listRow]}>
    {photo&&<View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <EventImage uri={item.destination?.imageUrl} fallback="neutral" fadeIn={false} style={StyleSheet.absoluteFill}/>
      <LinearGradient colors={['#08080a18','#08080a8c','#09090bee']} locations={[0,.42,1]} style={StyleSheet.absoluteFill}/>
    </View>}
    {!photo&&<View style={s.symbol}><CalendarDays size={20} color={colors.accent}/></View>}
    <View style={s.textColumn}>
      <Text style={[s.meta,photo&&s.photoMeta]}>{[live?copy('friendsHub.happening'):'',content.date].filter(Boolean).join(' · ')}</Text>
      <Text style={compact?s.rowTitle:s.cardTitle}>{content.title}</Text>
      <View style={s.groupLine}>
        {!compact&&item.members.length>0&&<View style={s.avatars} accessibilityLabel={copy('friendsHub.groupMembers')+': '+content.members}>
          {item.members.slice(0,3).map((member,i)=><View key={member.userId} style={[s.avatar,i>0&&{marginStart:-6}]}>
            <SocialPhoto initial={member.username} initialSize={10} uri={member.avatarUrl} style={s.avatarImage}/>
          </View>)}
        </View>}
        <Text style={[s.meta,photo&&s.photoMeta,{flexShrink:1}]}>{content.group}</Text>
      </View>
      {!compact&&item.stage==='replace_destination'&&<Text style={s.meta}>{copy('friendsHub.replaceHint')}</Text>}
    </View>
    <ChevronRight size={19} color={photo?'#fff':colors.muted}/>
  </OutingPressable>;
}

export function FriendsStarter({withoutFriends,open}:{withoutFriends:boolean;open:()=>void}){
  const {copy}=usePreferences('copy');
  return <View style={s.starterSlot}>
    <View style={s.starterBefore} />
    <View style={s.starter} testID="friends-empty">
      <View aria-hidden>
        <Svg width={132} height={118} viewBox="0 0 132 118">
          <Path d="M59 13H97Q119 13 119 35V53Q119 75 97 75H91L100 87Q102 90 98 89L75 75H59Q37 75 37 53V35Q37 13 59 13Z" fill={colors.surface} stroke={colors.line}/>
          <Path d="M35 38H74Q96 38 96 60V76Q96 98 74 98H52L32 108Q29 110 30 106L33 98Q13 97 13 76V60Q13 38 35 38Z" fill={colors.raised} stroke={colors.line}/>
          <Circle cx={40} cy={68} r={3.5} fill={colors.muted}/><Circle cx={54} cy={68} r={3.5} fill={colors.muted}/><Circle cx={68} cy={68} r={3.5} fill={colors.accent}/>
        </Svg>
      </View>
      <Text accessibilityRole="header" style={s.starterTitle}>{copy('friendsHub.emptyTitle')}</Text>
      <Text style={s.starterDescription}>{copy(withoutFriends?'friendsHub.emptyNoFriends':'friendsHub.emptyHint')}</Text>
      <ActionButton testID={withoutFriends?'friends-find-empty':'friends-create-empty'}
        title={copy(withoutFriends?'friendsHub.find':'groups.create')} onPress={open} style={s.action}/>
    </View>
    <View style={s.starterAfter} />
  </View>;
}

export function FriendsProposal({open,dismiss}:{open:()=>void;dismiss:()=>void}){
  const {copy}=usePreferences('copy');
  return <View style={s.prompt} testID="friends-proposal-prompt">
    <View style={s.promptHead}>
      <View style={s.textColumn}><Text style={s.rowTitle}>{copy('friendsHub.planTitle')}</Text><Text style={s.meta}>{copy('friendsHub.planHint')}</Text></View>
      <OutingPressable static testID="friends-dismiss-proposal" accessibilityRole="button"
        accessibilityLabel={copy('friendsHub.dismiss')} onPress={dismiss} style={s.dismiss}><X size={18} color={colors.muted}/></OutingPressable>
    </View>
    <ActionButton testID="friends-propose-event" title={copy('friendsHub.propose')} tone="ghost" size="compact"
      icon={<ArrowRight size={16} color={colors.accent}/>} onPress={open} style={s.promptAction}/>
  </View>;
}

const s=StyleSheet.create({
  card:{minHeight:104,padding:16,borderRadius:tokens.radius.overlay,backgroundColor:colors.raised,
    borderWidth:StyleSheet.hairlineWidth,borderColor:colors.line,overflow:'hidden',flexDirection:'row',alignItems:'center',gap:12},
  chosen:{minHeight:168},
  hero:{alignItems:'flex-end',backgroundColor:colors.surface},
  listRow:{minHeight:68,paddingVertical:10,paddingHorizontal:0,borderWidth:0,backgroundColor:'transparent'},
  symbol:{width:42,height:42,borderRadius:14,backgroundColor:colors.surface,alignItems:'center',justifyContent:'center',flexShrink:0},
  textColumn:{flex:1,minWidth:0,gap:5},
  meta:{color:colors.muted,fontSize:13,lineHeight:19},
  photoMeta:{color:'#ffffffd9'},
  cardTitle:{color:colors.text,fontSize:22,fontWeight:'700',letterSpacing:-.55},
  rowTitle:{color:colors.text,fontSize:16,fontWeight:'600'},
  groupLine:{alignItems:'center',gap:8,flexDirection:'row'},
  avatars:{flexDirection:'row',flexShrink:0},
  avatar:{borderWidth:1,borderRadius:99,borderColor:colors.raised},
  avatarImage:{width:22,height:22,borderRadius:11},
  starterSlot:{flexGrow:1,alignItems:'center',paddingVertical:12},
  starterBefore:{flexGrow:2},
  starterAfter:{flexGrow:3},
  starter:{alignItems:'center',width:'100%'},
  starterTitle:{fontSize:26,lineHeight:32,fontWeight:'600',letterSpacing:-.55,textAlign:'center',color:colors.text,marginTop:22},
  starterDescription:{fontSize:15,lineHeight:22,textAlign:'center',color:colors.muted,marginTop:8,maxWidth:260},
  action:{marginTop:24,minHeight:48,width:192,maxWidth:'100%'},
  prompt:{borderRadius:tokens.radius.overlay,backgroundColor:colors.surface,padding:16,gap:4},
  promptHead:{flexDirection:'row',gap:8,alignItems:'flex-start'},
  dismiss:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',marginEnd:-8,marginTop:-8},
  promptAction:{alignSelf:'flex-start',paddingHorizontal:0},
});
