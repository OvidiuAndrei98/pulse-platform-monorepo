import React from 'react';
import {StyleSheet,View,type ViewInstance} from 'react-native';
import type {GroupMessage} from '@packages/app-core/social/groups';
import {groupChatUpdate,groupEventDate} from '@packages/app-core/social/groupPresentation';
import {OutingPressable} from '../outings/OutingPrimitives';
import {Text} from '../ui/Text';
import {usePreferences} from '../usePreferences';
import {colors,tokens} from '../ui/theme';

/** Only provable changes belong in the conversation. Raw snapshots remain in
 * the store and the outing's full history, including changes without a delta. */
export function GroupHistoryUpdates({messages,previousBySeq,onResize}:{messages:readonly GroupMessage[];previousBySeq:ReadonlyMap<number,GroupMessage>;onResize?:(delta:number)=>void}){
 const {copy,language}=usePreferences('copy');
 const [expanded,setExpanded]=React.useState(false);
 const anchor=React.useRef<ViewInstance>(null),before=React.useRef<number|null>(null);
 const update=groupChatUpdate(messages,previousBySeq,language,copy);
 if(!update)return null;
 const {summary,entries}=update;
 const toggle=()=>{
  const node=anchor.current;
  if(!onResize||!node){setExpanded(value=>!value);return}
  node.measureInWindow((_x,y)=>{before.current=y;setExpanded(value=>!value)});
 };
 return <View testID={'group-history-updates-'+entries[0]!.message.id} style={s.block} onLayout={()=>{
  if(before.current===null)return;
  const y=before.current;before.current=null;
  requestAnimationFrame(()=>anchor.current?.measureInWindow((_x,nextY)=>onResize?.(y-nextY)));
 }}>
  <View ref={anchor} collapsable={false}>
   <Text testID={'group-system-update-'+entries[0]!.message.id} style={s.summary}>{summary}</Text>
  </View>
  {entries.length>1&&<OutingPressable static testID="group-show-changes" accessibilityState={{expanded}} onPress={toggle} style={s.toggle}>
   <Text style={s.label}>{copy(expanded?'groups.chatUpdateHide':'groups.chatUpdateShow')}</Text>
  </OutingPressable>}
  {expanded&&entries.length>1&&<View style={s.details} testID="group-update-details">{entries.map(({message,summary:entry,from,to})=><View key={message.id} style={s.entry}>
   <Text style={s.summary}>{entry}</Text>
   {!!from&&<Text style={s.meta}>{copy('groups.chatUpdateFrom',{value:from})}</Text>}
   {!!to&&<Text style={s.meta}>{copy('groups.chatUpdateTo',{value:to})}</Text>}
   <Text style={s.meta}>{groupEventDate(message.createdAt,language)}</Text>
  </View>)}</View>}
 </View>;
}

const s=StyleSheet.create({
 block:{paddingHorizontal:24,paddingVertical:8,gap:2,alignItems:'center'},
 summary:{fontSize:13,lineHeight:19,color:colors.muted,textAlign:'center'},
 toggle:{minHeight:44,minWidth:44,paddingHorizontal:tokens.spacing.sm,justifyContent:'center',alignItems:'center'},
 label:{fontSize:13,lineHeight:19,color:colors.text,fontWeight:'600',textAlign:'center'},
 details:{gap:tokens.spacing.md,maxWidth:470,alignSelf:'center'},
 entry:{gap:3},
 meta:{fontSize:12,lineHeight:17,color:colors.muted,textAlign:'center'},
});
