import React from 'react';
import type {GroupMessage} from '@packages/app-core/social/groups';
import {groupChatUpdate} from '@packages/app-core/social/groupPresentation';
import {OutingPressable} from '../outings/OutingPrimitives';
import {Text} from '../ui/Text';
import {usePreferences} from '../usePreferences';
import {colors} from '../ui/theme';

export function GroupHistoryUpdates({messages,previousBySeq,onOpen}:{messages:readonly GroupMessage[];previousBySeq:ReadonlyMap<number,GroupMessage>;onOpen?:()=>void}){
 const {copy,language}=usePreferences('copy');
 const update=groupChatUpdate(messages,previousBySeq,language,copy);
 if(!update)return null;
 const {summary,emphasis}=update,at=emphasis?summary.indexOf(emphasis):-1;
 return <OutingPressable static onPress={onOpen} testID={'group-history-updates-'+messages[0]!.id} style={{paddingHorizontal:18,minHeight:44,justifyContent:'center'}}>
  <Text testID={'group-system-update-'+messages[0]!.id} style={{fontSize:13,lineHeight:19,color:colors.muted,textAlign:'center'}}>
   {at<0?summary:<>{summary.slice(0,at)}<Text style={{fontWeight:'600',color:colors.text}}>{emphasis}</Text>{summary.slice(at+emphasis!.length)}</>}
  </Text>
 </OutingPressable>;
}
