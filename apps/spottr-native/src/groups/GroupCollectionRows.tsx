import React from 'react';
import {StyleSheet, View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {ArrowRight, ChevronRight, CalendarDays, Plus} from 'lucide-react-native';
import {sharedCover, type OutingCollectionRow, type CollectionMonth} from '@packages/app-core/social/groupCollections';
import {groupEventDate, type SharedEventEntry} from '@packages/app-core/social/groupPresentation';
import {MemberAvatar, OutingPressable} from '../outings/OutingPrimitives';
import {EventImage} from '../ui/common';
import {Text} from '../ui/Text';
import {colors} from '../ui/theme';
import {usePreferences} from '../usePreferences';
import {g} from './GroupPage';
import {GroupActionSheet} from './GroupActionSheet';

export function MonthHeading({month}: {month: CollectionMonth}) {
  return month ? <View style={[s.row,s.month]}>
    <Text style={[g.heading,s.fill]} accessibilityRole="header">{month.month}</Text>
    <Text style={g.muted}>{month.year}</Text>
  </View> : null;
}

function Poster({uri}: {uri?: string}) {
  return <View style={StyleSheet.absoluteFill} pointerEvents="none">
    <EventImage uri={uri} style={StyleSheet.absoluteFill} fallback="neutral"/>
    <LinearGradient style={StyleSheet.absoluteFill} colors={['#0000001c','#08080e16','#08070df2']} locations={[0,.22,1]}/>
  </View>;
}

export function OutingRow({row,open,suggest}: {row: OutingCollectionRow; open: ()=>void; suggest: ()=>void}) {
  const {copy}=usePreferences('copy');
  const {plan,calendar,chosen,label,caption,compare,photos}=row;
  return <View style={[s.card,row.primary&&{borderWidth:1,borderColor:"#ff3a7370"}]}>
    <OutingPressable testID={'group-outing-row-'+plan.id} onPress={open}
      accessibilityLabel={[row.date,label,caption,...photos.map(p=>p.option.title+' '+p.votes)].filter(Boolean).join(', ')}
      style={s.outing}>
      <View style={s.row}>
        {chosen?.imageUrl ? <EventImage uri={chosen.imageUrl} style={s.thumbnail} fallback="neutral"/> :
          calendar ? <View style={s.calendar}>
            <Text style={s.weekday}>{calendar.weekday}</Text><Text style={s.day}>{calendar.day}</Text>
          </View> : <CalendarDays size={28} color={colors.muted}/>}
        <View style={s.fill}>
          <Text style={s.heading}>{label}</Text>
          <Text style={g.caption}>{[chosen?.imageUrl&&row.date,caption].filter(Boolean).join(' · ')}</Text>
        </View>
        <ChevronRight size={17} color={colors.muted}/>
      </View>
      {compare&&<>
        <View style={{flexDirection:'row',gap:6}}>
          {photos.map(({option,votes})=><View key={option.eventId+':'+option.sessionId} style={s.option}>
            <Poster uri={option.imageUrl}/>
            <Text style={s.optionTitle}>{option.title}</Text>
            <Text style={s.optionCaption}>{votes}</Text>
          </View>)}
        </View>
        <View style={s.row}>
          <View style={[s.fill,{flexDirection:'row'}]}>
            {row.members.map((member,i)=><View key={member.userId} style={{marginLeft:i?-5:0}}>
              <MemberAvatar name={member.username} userId={member.userId} uri={member.avatarUrl} size={24}/>
            </View>)}
          </View>
          <Text style={s.link}>{copy('groups.infoVote')}</Text><ArrowRight size={16} color={s.link.color}/>
        </View>
      </>}
    </OutingPressable>
    {row.suggest&&<OutingPressable style={[s.row,s.suggest]} testID={'group-outing-suggest-'+plan.id}
      onPress={suggest} accessibilityLabel={copy('groups.proposeEvent')}>
      <Plus size={16} color={s.link.color}/><Text style={[s.link,s.fill]}>{copy('groups.proposeEvent')}</Text>
    </OutingPressable>}
  </View>;
}

type Cover = ReturnType<typeof sharedCover>;
type PosterProps = {
  entry: SharedEventEntry; cover: Cover; actions: React.ReactNode; restriction?: string;
  open: ()=>void; outing: ()=>void; showSources: ()=>void;
};
export function SharedPoster({entry,cover,actions,restriction,open,outing,showSources}: PosterProps) {
  const {copy}=usePreferences('copy');
  const event=entry.event!;
  return <View style={s.card}>
    <View style={s.event}>
      <Poster uri={event.imageUrl}/>
      <OutingPressable static testID={'group-shared-preview-'+entry.id} onPress={open}
        accessibilityLabel={[event.title,cover.date,cover.place,restriction].filter(Boolean).join(', ')} style={StyleSheet.absoluteFill}/>
      <View style={s.toolbar} pointerEvents="box-none">
        <View pointerEvents="none"><Text style={s.tag}>{[cover.date,restriction].filter(Boolean).join(' · ')}</Text></View>
        {actions}
      </View>
      <View pointerEvents="none">
        <Text style={s.eventTitle}>{event.title}</Text>
        <Text style={s.optionCaption}>{cover.place}</Text>
      </View>
    </View>
    <View style={s.caption}>
      <OutingPressable static style={s.sources} testID={'group-shared-by-'+entry.id} onPress={showSources}
        accessibilityLabel={copy('groups.infoSources')+', '+cover.by}>
        {cover.authors.map((author,i)=><View key={author.senderId} style={{marginLeft:i?-10:0}}>
          <MemberAvatar name={author.username} uri={author.avatarUrl} userId={author.senderId} size={23}/>
        </View>)}
        <Text style={[g.caption,{flexShrink:1}]}>{cover.by}</Text>
      </OutingPressable>
      {!!entry.outingId&&<OutingPressable static testID={'group-shared-outing-'+entry.id} onPress={outing}
        accessibilityLabel={copy('groups.viewOuting')} style={s.sources}>
        <Text style={[s.link,{flexShrink:1}]}>{copy('groups.viewOuting')}</Text><ChevronRight size={16} color={s.link.color}/>
      </OutingPressable>}
    </View>
  </View>;
}

export function SharedSources({entry,closing,close,onDismiss}: {
  entry: SharedEventEntry; closing:boolean; close:()=>void; onDismiss:()=>void;
}) {
  const {copy,language}=usePreferences('copy');
  return <GroupActionSheet closing={closing} title={copy('groups.infoSources')} testID="group-shared-sources"
    onRequestClose={close} onDismiss={onDismiss}>
    {(entry.sources??[entry]).map(message=><View key={message.id} style={s.row} testID={'group-source-'+message.id}>
      <MemberAvatar name={message.username||'–'} uri={message.avatarUrl} userId={message.senderId}/>
      <View style={s.fill}>
        <Text style={s.optionTitle}>{message.username||copy('groups.infoUnknownSource')}</Text>
        <Text style={g.caption}>{groupEventDate(message.createdAt,language)}</Text>
        {!!message.event&&<Text style={g.body}>{message.event.title}</Text>}
        {!!message.content&&<Text style={g.body}>{message.content}</Text>}
      </View>
    </View>)}
  </GroupActionSheet>;
}

const s=StyleSheet.create({
  row:{flexDirection:'row',alignItems:'center',gap:10},
  fill:{flex:1,minWidth:0,gap:3},
  month:{paddingTop:10,paddingBottom:12},
  card:{borderRadius:24,borderCurve:'continuous',overflow:'hidden',backgroundColor:colors.raised},
  outing:{gap:14,padding:14},
  heading:{fontSize:17,fontWeight:'600',lineHeight:22,color:colors.text},
  thumbnail:{width:50,height:52,borderRadius:13},
  calendar:{minWidth:50,minHeight:52,alignItems:'center',justifyContent:'center',borderRadius:13,backgroundColor:'#fffafb'},
  weekday:{fontWeight:'700',color:'#d3003d',fontSize:10,lineHeight:12},
  day:{fontWeight:'700',color:'#141319',fontSize:24,lineHeight:25},
  option:{flex:1,minWidth:0,minHeight:132,justifyContent:'flex-end',gap:3,borderRadius:16,borderCurve:'continuous',overflow:'hidden',padding:10},
  optionTitle:{fontSize:15,fontWeight:'600',lineHeight:19,color:'white'},
  optionCaption:{fontSize:13,lineHeight:18,color:'#eeeef2'},
  suggest:{minHeight:44,paddingHorizontal:14,paddingBottom:10,gap:6},
  link:{fontSize:13.5,lineHeight:18,fontWeight:'600',color:'#ff456f'},
  event:{minHeight:172,borderRadius:23,borderBottomLeftRadius:12,borderBottomRightRadius:12,borderCurve:'continuous',padding:13,overflow:'hidden',justifyContent:'space-between',gap:15},
  toolbar:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:5},
  tag:{fontWeight:'600',fontSize:12,lineHeight:17,color:'white',paddingHorizontal:10,paddingVertical:6,borderRadius:18,backgroundColor:'#131317aa',overflow:'hidden'},
  eventTitle:{fontWeight:'700',fontSize:22,lineHeight:27,color:'white',letterSpacing:-.65},
  caption:{flexDirection:'row',gap:6,flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',paddingHorizontal:13,paddingVertical:3},
  sources:{minHeight:46,flexDirection:'row',gap:5,alignItems:'center',flexShrink:1},
});
