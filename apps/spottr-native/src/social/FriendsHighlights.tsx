import React from 'react';
import {StyleSheet,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {ArrowRight,CalendarDays,CalendarPlus,ChevronRight,ImageIcon,Plus,Ticket,X} from 'lucide-react-native';
import Svg,{Circle,Path} from 'react-native-svg';
import type {FriendsOuting} from '@packages/app-core/social/friendsOutings';
import {friendsHighlight} from '@packages/app-core/social/friendsOutings';
import {usePreferences} from '../usePreferences';
import {OutingPressable} from '../outings/OutingPrimitives';
import {ActionButton} from '../ui/ActionButton';
import {EventImage} from '../ui/common';
import {Text} from '../ui/Text';
import {colors,tokens} from '../ui/theme';
import {SocialPhoto} from './components';

function OutingCover({uri}:{uri?:string}){
  const [failed,setFailed]=React.useState<string>();
  return uri&&failed!==uri?<EventImage uri={uri} style={StyleSheet.absoluteFill} fallback="neutral" fadeIn={false} onError={()=>setFailed(uri)}/>
    :<ImageIcon size={18} color={colors.muted}/>;
}

export function OutingHighlight({item,actor,now,open,compact=false}:{item:FriendsOuting;actor:string;now:number;open:()=>void;compact?:boolean}){
  const {copy,language}=usePreferences('copy'),content=friendsHighlight(item,actor,language,copy,now);
  const hero=!compact&&!!item.destination;
  return <OutingPressable static testID={compact?'friends-outing-'+item.outingId:'friends-next-outing-card'}
    accessibilityRole="button" accessibilityLabel={content.label} onPress={open} style={s.highlight}>
    {hero?<><View style={s.poster}>
      {!!item.destination?.imageUrl&&<EventImage uri={item.destination.imageUrl} fallback="neutral" fadeIn={false} style={StyleSheet.absoluteFill}/>}
      <LinearGradient colors={['#08080a1f','#08080a30','#09090ba8','#09090bf5']} locations={[0,.3,.65,1]} style={StyleSheet.absoluteFill}/>
      <View style={s.pills}>
        <View style={s.pill}><CalendarDays size={14} color="#fff"/><Text style={s.pillText}>{content.date}</Text></View>
        {!!content.ticket&&<View style={s.pill}><Ticket size={15} color="#fff"/><Text style={s.pillText}>{content.ticket}</Text></View>}
      </View>
      <View style={s.posterTitle}>
        <View style={s.textColumn}><Text style={s.title}>{content.title}</Text>{!!content.venue&&<Text style={s.venue}>{content.venue}</Text>}</View>
        <ChevronRight size={19} color="#fff"/>
      </View>
    </View>
    <View style={s.groupLine}>
      {content.avatars.length>0&&<View style={s.avatars}>
        {content.avatars.map((person,i)=><View key={person.userId} style={[s.avatar,i>0&&{marginStart:-6}]}>
          <SocialPhoto initial={person.username} initialSize={10} uri={person.avatarUrl} style={s.avatarImage}/>
        </View>)}
      </View>}
      <Text style={[s.meta,s.group]}>{content.groupLine}</Text><Text style={s.accent}>{content.action}</Text>
    </View>
    {!!content.conflict&&<Text style={s.meta}>{content.conflict}</Text>}</>:<View style={[s.card,compact&&s.listRow]}>
      {content.covers.length ? <View testID="friends-outing-covers" style={content.covers.length===1?s.singleCover:s.stack}>
        {content.covers.map((uri,index)=><View key={index} testID="friends-outing-cover"
          style={[s.thumb,content.covers.length===2&&(index===0?s.back:s.front)]}>
          <OutingCover uri={uri}/>
        </View>)}
      </View>:<View style={s.symbol}><Text style={s.weekday}>{content.weekday}</Text><Text style={s.day}>{content.day}</Text></View>}
      <View style={s.textColumn}>
        <Text style={s.meta}>{content.groupLine}</Text>
        <Text style={compact?s.rowTitle:s.cardTitle}>{content.title}</Text>
        {compact&&item.destination?<Text style={s.meta}>{[content.date,content.ticket,item.needsReconfirmation&&content.action,content.conflict].filter(Boolean).join(' · ')}</Text>:<View style={s.actionLine}>
          {content.propose&&<Plus size={14} color={colors.accent}/>}<Text style={s.accent}>{content.action}</Text>
        </View>}
      </View>
      <ChevronRight size={19} color={colors.text}/>
    </View>}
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

export function FriendsProposal({open,dismiss,group}:{open:()=>void;dismiss?:()=>void;group?:string}){
  const {copy}=usePreferences('copy');
  if(group!==undefined)return <LinearGradient style={s.solo} colors={['#301522',colors.raised]} testID="friends-proposal-prompt">
    <CalendarPlus size={23} color={colors.accent}/>
    <Text accessibilityRole="header" style={s.soloTitle}>{copy('groups.whereNext')}</Text>
    <Text style={s.soloHint}>{copy('groups.nextIdea',{group})}</Text>
    <ActionButton testID="friends-propose-event" title={copy('groups.newOutingAction')} onPress={open} style={s.soloAction}/>
  </LinearGradient>;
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
  highlight:{gap:12,width:'100%'},
  card:{minHeight:100,padding:15,borderRadius:23,backgroundColor:colors.raised,flexDirection:'row',alignItems:'center',gap:14},
  stack:{width:69,height:65,flexShrink:0},
  singleCover:{width:50,height:61,flexShrink:0},
  thumb:{width:50,height:61,overflow:'hidden',borderRadius:13,borderWidth:2,borderColor:colors.raised,backgroundColor:colors.surface,alignItems:'center',justifyContent:'center'},
  back:{position:'absolute',top:0,left:1,transform:[{rotate:'-9deg'}]},
  front:{position:'absolute',top:5,left:19,transform:[{rotate:'8deg'}]},
  poster:{minHeight:204,paddingVertical:15,paddingHorizontal:16,borderRadius:24,backgroundColor:colors.raised,overflow:'hidden',justifyContent:'space-between',gap:32},
  posterTitle:{flexDirection:'row',alignItems:'center',gap:6},
  title:{fontSize:28,fontWeight:'700',letterSpacing:-.8,color:'#fff'},
  venue:{fontSize:13,color:'#fff'},
  pills:{flexDirection:'row',justifyContent:'space-between',gap:6,flexWrap:'wrap'},
  pill:{flexDirection:'row',alignItems:'center',gap:6,backgroundColor:'#08080abb',paddingHorizontal:11,paddingVertical:7,borderRadius:18,maxWidth:'100%'},
  pillText:{fontSize:12,fontWeight:'600',color:'#fff',flexShrink:1},
  listRow:{minHeight:68,paddingVertical:8,paddingHorizontal:0,backgroundColor:'transparent'},
  symbol:{minWidth:56,minHeight:66,padding:7,borderRadius:17,backgroundColor:'#302029',alignItems:'center',justifyContent:'center',flexShrink:0},
  weekday:{fontSize:12,fontWeight:'700',color:colors.accent},
  day:{fontSize:26,fontWeight:'700',color:colors.text},
  textColumn:{flex:1,minWidth:0,gap:4},
  meta:{color:colors.muted,fontSize:13,lineHeight:19},
  cardTitle:{color:colors.text,fontSize:17,fontWeight:'700',letterSpacing:-.3},
  rowTitle:{color:colors.text,fontSize:16,fontWeight:'600'},
  actionLine:{flexDirection:'row',alignItems:'center',gap:6},
  accent:{color:colors.accent,fontSize:13,fontWeight:'600',flexShrink:1},
  groupLine:{alignItems:'center',gap:6,flexDirection:'row',flexWrap:'wrap'},
  group:{flexGrow:1,flexShrink:1,flexBasis:90},
  avatars:{flexDirection:'row',flexShrink:0},
  avatar:{borderWidth:1,borderRadius:99,borderColor:colors.raised},
  avatarImage:{width:26,height:26,borderRadius:13},
  solo:{alignItems:'center',paddingVertical:24,paddingHorizontal:18,borderRadius:26,gap:8},
  soloTitle:{fontSize:22,fontWeight:'700',letterSpacing:-.5,color:colors.text,textAlign:'center'},
  soloHint:{fontSize:14,lineHeight:20,color:colors.muted,maxWidth:290,textAlign:'center'},
  soloAction:{marginTop:10,minHeight:46,alignSelf:'center'},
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
