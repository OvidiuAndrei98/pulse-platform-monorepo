import React from 'react';
import {StyleSheet,View,type StyleProp,type ViewStyle} from 'react-native';
import {GroupPin} from './GroupPin';
import {CalendarDays,ChevronRight} from 'lucide-react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {groupMembershipCounts,type FriendGroup} from '@packages/app-core/social/groups';
import {conversationTitle,conversationPreview,groupEventDate,groupNightDate,outingTitle,outingContextLabel,pinnedOutingPresentation} from '@packages/app-core/social/groupPresentation';
import type {OutingPlan} from '@packages/app-core/outings/model';
import {outingDate} from '@packages/app-core/outings/presentation';
import {useAuth} from '../auth/AuthProvider';
import {usePreferences} from '../usePreferences';
import {MemberAvatar,OutingPressable} from '../outings/OutingPrimitives';
import {EventImage} from '../ui/common';
import {Text} from '../ui/Text';
import {colors,tokens} from '../ui/theme';
import {groupStyles as g} from './groupStyles';
import {readGroupPosterTone} from './readPosterTone';
import {getPosterInk,PosterInk} from './PosterInk';
import {cachedPosterTone} from '@packages/app-core/presentation/posterTone';

export function GroupAvatar({group,size=48}:{group:FriendGroup;size?:number}){
 const {user}=useAuth('account');
 const members=[...group.members.filter(m=>m.status==='accepted'&&m.userId!==user?.id),...group.members.filter(m=>m.status==='pending')].slice(0,2);
 if(!members.length)members.push(...group.members);
 const photo=members.length>1?Math.round(size*.69):size;
 return <View pointerEvents="none" style={{width:size,height:size,flexShrink:0}}>{members.map((member,index)=><View key={member.userId} style={{position:'absolute',left:index?size-photo:0,top:index?size-photo:0,opacity:member.status==='pending'?.55:1}}><MemberAvatar name={member.username} uri={member.avatarUrl} userId={member.userId} size={photo}/></View>)}</View>;
}

export function ConversationRow({group,onPress,preview,testID,disabled=false,overview=false,multiline=false}:{group:FriendGroup;onPress:()=>void;preview?:string;testID?:string;disabled?:boolean;overview?:boolean;multiline?:boolean}){
 const {copy,language}=usePreferences('copy'),{user}=useAuth('account');
 const title=conversationTitle(group,user?.id,overview);
 const timestamp=group.activityAt&&Date.parse(group.activityAt);
 const unread=group.status==='accepted'&&group.unread>0;
 const time=timestamp?new Intl.DateTimeFormat(language,{...(new Date(timestamp).toDateString()===new Date().toDateString()?{hour:'2-digit' as const,minute:'2-digit' as const,hourCycle:'h23' as const}:{day:'numeric' as const,month:'short' as const})}).format(new Date(timestamp)):undefined;
 const detail=preview??conversationPreview(group,language,copy),lines=overview&&multiline?2:1;
 const stamp=!!time&&group.status==='accepted'?<Text testID={overview?'friends-group-time':undefined} style={g.caption}>{time}</Text>:null;
 const badge=unread?<View style={s.unread}><Text style={[g.caption,{color:colors.onAction,fontWeight:'600'}]}>{group.unread>99?'99+':group.unread}</Text></View>:null;
 const heading=<Text numberOfLines={lines} style={[g.body,overview&&s.overviewTitle,{fontWeight:unread?'700':'600'}]}>{title}</Text>;
 return <OutingPressable static={overview} testID={testID??'group-row-'+group.id} accessibilityLabel={[title,detail].join(', ')} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.conversation,overview&&s.overview]}>
  <GroupAvatar group={group} size={overview?44:48}/><View style={s.flex}>
   {overview?<View style={[s.overviewHeadline,multiline&&s.overviewHeadlineExpanded]}>{heading}{stamp}</View>:heading}
   <Text numberOfLines={lines} style={[g.muted,group.status==='pending'&&{color:colors.text}]}>{detail}</Text>
  </View>{overview?badge:<View style={s.trailing}>{stamp}{badge}</View>}
 </OutingPressable>;
}

type EventPreviewProps={title:string;startTime?:string;imageUrl?:string;location?:string;city?:string;stage?:string;separateActions?:boolean;variant?:'compact'|'media'|'detail'|'message'|'chat';onPress?:()=>void;disabled?:boolean;testID?:string;trailing?:React.ReactNode;children?:React.ReactNode;style?:StyleProp<ViewStyle>;accessibilityLabel?:string};
export function EventPreview({title,startTime,imageUrl,location,city,stage,separateActions,variant='compact',onPress,disabled,testID,trailing,children,style,accessibilityLabel}:EventPreviewProps){
 const {language}=usePreferences('copy'),media=variant==='media'||variant==='detail',message=variant==='message';
 const cover=React.useRef<React.ComponentRef<typeof View>>(null);
 const currentUri=React.useRef(imageUrl);
 currentUri.current=imageUrl;
 const [paperUri,setPaperUri]=React.useState<string>();
 const place=[location,city&&city!==location?city:undefined].filter(Boolean).join(' · ');
 if(variant==='chat'){
  const metadata=[groupEventDate(startTime,language),location||city].filter(Boolean).join(' · ');
  const picture=<>
   <View testID={testID+'-cover'} style={s.chatCover}><EventImage uri={imageUrl} fallback="neutral" fadeIn={false} style={StyleSheet.absoluteFill}/></View>
   <View testID={testID+'-body'} style={s.chatBody}>
    <Text style={s.chatTitle}>{title}</Text>
    {!!metadata&&<Text style={s.messageMeta}>{metadata}</Text>}
    {!!stage&&<Text style={s.messageMeta}>{stage}</Text>}
   </View>
  </>;
  return <View testID={testID} style={[s.mediaCard,style]}>
   {onPress?<OutingPressable static onPress={onPress} disabled={disabled} accessibilityLabel={accessibilityLabel??[title,metadata,stage].filter(Boolean).join(', ')}>{picture}</OutingPressable>:picture}
   {!!children&&<View testID={testID+'-actions'} style={s.chatActions}>{children}</View>}
  </View>;
 }
 if(media){
  const date=groupEventDate(startTime,language);
  const paper=!!imageUrl&&(paperUri===imageUrl||cachedPosterTone(imageUrl)===true), ink=getPosterInk(paper);
  const sample=()=>{
   if(imageUrl)void readGroupPosterTone(imageUrl,cover.current).then(light=>{
    if(imageUrl===currentUri.current)setPaperUri(light?imageUrl:undefined);
   });
  };
  const preview=<View ref={cover} testID={(testID??'group-event-preview')+'-cover'} style={[s.invitationCover,variant==='detail'&&s.detailCover]}>
   <EventImage uri={imageUrl} fallback="neutral" fadeIn={false} onLoad={sample} style={StyleSheet.absoluteFill}/>
   <View testID={(testID??'group-event-preview')+'-body'} style={s.posterLine}>
    <LinearGradient pointerEvents="none" colors={[`${ink.surface}00`,`${ink.surface}16`,`${ink.surface}64`,`${ink.surface}c7`,`${ink.surface}f7`,ink.surface]} locations={[0,.12,.27,.46,.82,1]} style={StyleSheet.absoluteFill}/>
    <View style={s.posterMeta}>
     {!!date&&<Text style={[s.invitationDate,paper&&{color:ink.text}]}>{date}</Text>}
     {!!stage&&<Text style={[s.invitationStage,paper&&{color:ink.secondary}]}>{stage}</Text>}
    </View>
    <Text style={[s.invitationTitle,paper&&{color:ink.text}]}>{title}</Text>
    {!!place&&<Text style={[s.invitationPlace,paper&&{color:ink.secondary}]}>{place}</Text>}
   </View>
  </View>;
  const label=accessibilityLabel??[title,groupEventDate(startTime,language),place,stage].filter(Boolean).join(', ');
  return <View testID={testID} style={[s.mediaCard,{backgroundColor:ink.surface},style]}>{onPress?<OutingPressable static accessibilityLabel={label} disabled={disabled} onPress={onPress} style={{width:'100%'}}>{preview}</OutingPressable>:preview}{!!children&&<PosterInk.Provider value={ink}><View testID={(testID??'group-event-preview')+'-actions'} style={s.coverActions}>{children}</View></PosterInk.Provider>}</View>;
 }
 const details=<><EventImage uri={imageUrl} fallback="neutral" style={message?s.messageThumbnail:s.thumbnail}/><View style={s.flex}><Text style={message?s.messageTitle:g.heading} numberOfLines={2}>{title}</Text>{!!startTime&&<Text style={message?s.messageMeta:g.muted}>{groupEventDate(startTime,language)}</Text>}{!!place&&<Text style={message?s.messageMeta:g.muted} numberOfLines={2}>{place}</Text>}{!separateActions&&children}</View>{trailing}</>;
 const bodyStyle=[s.eventRow,message&&{paddingVertical:0}];
 return <View testID={testID} style={[s.compactCard,style]}>{onPress?<OutingPressable static accessibilityLabel={accessibilityLabel??title} disabled={disabled} onPress={onPress} style={bodyStyle}>{details}</OutingPressable>:<View style={bodyStyle}>{details}</View>}{separateActions&&children}</View>;
}

export function OutingSummary({plan,onPress,testID,compact=false,otherCount=0}:{plan:OutingPlan;onPress:()=>void;testID?:string;compact?:boolean;otherCount?:number}){
 const {copy,language}=usePreferences('copy'),event=plan.options.find(o=>o.eventId===plan.chosenEventId);
 const state=plan.lifecycle==='cancelled'?'groups.cancelled':plan.lifecycle==='completed'?'groups.completed':event?'groups.chosen':plan.options.length?'groups.suggestionsCount':'groups.noEventChosen';
 if(compact){
  const pinned=pinnedOutingPresentation([plan],language,copy);
  const title=pinned?.title??outingTitle(plan,language);
  const options=pinned?.covers??[];
  const more=otherCount>0?copy('groups.moreOutings',{count:otherCount}):'';
  const vote=options.length>1?copy('groups.ballotVote'):'';
  return <GroupPin testID={testID} label={[title,pinned?.subtitle,vote,more].filter(Boolean).join(', ')} onPress={onPress}>
   {options.length?<View style={{flexDirection:'row'}}>{options.map((option,i)=><View key={option.eventId} style={{width:34,height:40,marginLeft:i?-13:0,transform:[{rotate:options.length===1?'0deg':i?'7deg':'-7deg'}],borderRadius:9,overflow:'hidden',backgroundColor:colors.raised}}><EventImage uri={option.imageUrl} style={StyleSheet.absoluteFill}/></View>)}</View>:<CalendarDays size={26} color={colors.muted}/>}
   <View style={s.flex}><Text style={[g.muted,{color:colors.text,fontWeight:'600'}]}>{title}</Text><Text style={g.caption}>{pinned?.subtitle??plan.city}{more?' · '+more:''}</Text></View>
   {!!vote&&<Text style={[g.caption,{color:'#ff6a92',fontWeight:'600'}]}>{vote}</Text>}
   <ChevronRight size={17} color={vote?'#ff6a92':colors.muted}/>
  </GroupPin>;
 }
 const title=event?.title??outingTitle(plan,language);
 const context=outingContextLabel({...plan,title:event?.title??plan.title},language);
 return <OutingPressable testID={testID} accessibilityLabel={[title,context,copy(state,{count:plan.options.length})].filter(Boolean).join(', ')} onPress={onPress} style={s.summary}>
  {event?<EventImage uri={event.imageUrl} style={{width:48,height:56,borderRadius:tokens.radius.field}}/>:<View style={s.date}><Text style={[g.heading,{fontSize:24,lineHeight:28}]}>{outingDate(plan.outingDate,language,'day')||'—'}</Text><Text style={g.caption}>{outingDate(plan.outingDate,language,'month')}</Text></View>}
  <View style={s.flex}><Text numberOfLines={2} style={[g.body,{fontWeight:'600'}]}>{title}</Text>{!!context&&<Text style={g.muted}>{context}</Text>}<Text style={g.caption}>{copy(state,{count:plan.options.length})}</Text></View><ChevronRight size={18} color={colors.muted}/>
 </OutingPressable>;
}

export function MessageMeta({time,mine=false,testID}:{time:string;mine?:boolean;testID?:string}){
 return <Text testID={testID} style={[g.caption,{alignSelf:mine?'flex-end':'flex-start',marginHorizontal:4,marginTop:4}]}>{time}</Text>;
}

const s=StyleSheet.create({
 overview:{minHeight:76,gap:tokens.spacing.md},
 overviewHeadline:{flexDirection:'row',alignItems:'baseline',gap:tokens.spacing.sm},
 overviewHeadlineExpanded:{flexDirection:'column',alignItems:'flex-start',gap:2},
 overviewTitle:{flexShrink:1,minWidth:0,fontSize:16,lineHeight:21,flexGrow:1},
 flex:{flex:1,minWidth:0,gap:4},conversation:{flexDirection:'row',alignItems:'center',gap:tokens.spacing.md,paddingVertical:tokens.spacing.md,minHeight:72},trailing:{alignSelf:'flex-start',alignItems:'flex-end',gap:8,paddingTop:4},unread:{minWidth:22,minHeight:22,borderRadius:11,backgroundColor:colors.action,alignItems:'center',justifyContent:'center',paddingHorizontal:6},
 compactCard:{width:'100%'},eventRow:{flexDirection:'row',alignItems:'center',gap:tokens.spacing.md,paddingVertical:tokens.spacing.sm},thumbnail:{width:88,height:108,borderRadius:tokens.radius.field},
 messageThumbnail:{width:72,height:88,borderRadius:tokens.radius.field},messageTitle:{fontSize:16,lineHeight:21,fontWeight:'600',color:colors.text},messageMeta:{fontSize:13,lineHeight:18,color:colors.muted},
 mediaCard:{backgroundColor:colors.surface,borderRadius:tokens.radius.surface,overflow:'hidden',width:'100%'},
 chatCover:{width:'100%',aspectRatio:2.85,backgroundColor:colors.raised},
 chatBody:{gap:3,paddingHorizontal:12,paddingTop:8,paddingBottom:4},
 chatTitle:{fontSize:17,lineHeight:22,fontWeight:'600',color:colors.text},
 chatActions:{paddingHorizontal:10,paddingTop:3,paddingBottom:8},
 invitationCover:{width:'100%',minHeight:156,position:'relative',justifyContent:'flex-end',overflow:'hidden',backgroundColor:colors.raised},
 detailCover:{minHeight:200},
 posterLine:{paddingTop:44,paddingHorizontal:14,paddingBottom:6,gap:2},
 posterMeta:{flexDirection:'row',alignItems:'baseline',justifyContent:'space-between',flexWrap:'wrap',gap:3,columnGap:10},
 invitationDate:{fontSize:12,lineHeight:17,fontWeight:'600',color:'#fff',fontVariant:['tabular-nums']},
 invitationStage:{fontSize:11,lineHeight:16,color:'#eeeef1'},
 invitationTitle:{fontSize:23,lineHeight:27,fontWeight:'700',letterSpacing:-0.65,color:'#fff'},
 invitationPlace:{fontSize:13,lineHeight:18,color:'#d5d5d9'},
 coverActions:{paddingTop:4,paddingBottom:tokens.spacing.md,paddingHorizontal:tokens.spacing.md,justifyContent:'center',minHeight:56},
 summary:{flexDirection:'row',gap:tokens.spacing.md,alignItems:'center',paddingVertical:tokens.spacing.md},date:{width:48,minHeight:56,alignItems:'center',justifyContent:'center',gap:2},
});
