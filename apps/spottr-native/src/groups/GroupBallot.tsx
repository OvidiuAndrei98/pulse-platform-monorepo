import {ActivityIndicator,Pressable,StyleSheet,View} from 'react-native';
import {Check} from 'lucide-react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {MemberAvatar} from '../outings/OutingPrimitives';
import {usePreferences} from '../usePreferences';
import {Text} from '../ui/Text';
import {EventImage} from '../ui/common';
import {ChatBallot} from './ChatBallot';
import {colors} from '../ui/theme';
import {useRef,type ReactNode} from 'react';
import {chooseProposal,confirmedSelection,saveComparison,type Comparison,type Selection} from '@packages/app-core/social/groupComparison';
import type {GroupsStore} from '@packages/app-core/social/groups';
import type {OutingPlan} from '@packages/app-core/outings/model';

export type BallotProps={
 ballot:Comparison;store:GroupsStore;groupId:string;plan:OutingPlan;actor?:string;busy:boolean;
 onEvent:(id:string)=>void;onOpen?:()=>void;
};
type Page={selection:Selection;setSelection:(value:Selection)=>void;menu:(option:OutingPlan['options'][number])=>ReactNode};
export function GroupBallot({page,...props}:BallotProps&{page?:Page}) {
 return page?<OutingBallot {...props} page={page}/>:<ChatBallot {...props}/>;
}

function OutingBallot({ballot,store,groupId,plan,actor,busy,onEvent,page}:BallotProps&{page:Page}) {
 const {copy}=usePreferences('copy');
 const pending=useRef(false);
 const {selection:state,setSelection:update}=page;
 const selected=confirmedSelection(ballot,state.choice);
 const blocked=busy||!!state.pending;
 const submit=async(key:string,action:'vote'|'choose')=>{
  if(blocked||pending.current)return;
  pending.current=true;
  update({...state,pending:true,error:undefined});
  const error=await saveComparison(store,groupId,plan.id,actor,ballot,key,action);
  pending.current=false;
  update({error});
 };
 const error=state.error??(state.choice&&!selected?'groups.responseContextChanged':undefined);
 const pick=(key:string)=>{if(!blocked)update(chooseProposal(ballot,key))};

 return <View style={b.page} testID={'group-ballot-'+plan.id}>
  {ballot.options.map(({option,key,voters,supported,canVote,price,venue,proposer,count})=>{
   const checked=key===selected?.key;
   const label=[option.title,venue,price,proposer&&copy('groups.ballotProposed',{name:proposer.username,event:option.title})].filter(Boolean).join(', ');
   const choose=ballot.canDecide&&<Pressable testID={'group-choose-'+option.eventId} accessibilityRole="radio" accessibilityState={{checked,disabled:blocked}} accessibilityLabel={copy('groups.pickEvent',{event:option.title})} disabled={blocked} onPress={()=>pick(key)} style={b.pick}>
    <View style={[b.radio,checked&&b.selected]}>{checked&&<Check size={18} color="white"/>}</View>
   </Pressable>;
   const vote=<Pressable testID={'group-preference-'+option.eventId+'-toggle'} accessibilityRole="button" accessibilityLabel={copy('groups.eventYes')+' · '+option.title} accessibilityState={{selected:supported,disabled:blocked||!canVote}} disabled={blocked||!canVote} onPress={()=>void submit(key,'vote')} style={b.hit}>
    <View style={[b.vote,supported&&b.selectedSoft]}>{supported&&<Check size={14} color="#ff88aa"/>}<Text style={[b.label,supported&&{color:'#ff88aa'}]}>{copy('groups.eventYes')}</Text></View>
   </Pressable>;
   const amount=price&&<Text style={b.price}>{price}</Text>;
   return <View key={key} testID={'group-proposal-'+option.eventId} style={[b.tile,checked&&b.outline]}>
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={'group-option-open-'+option.eventId} style={StyleSheet.absoluteFill} onPress={()=>onEvent(option.eventId)}>
     <EventImage uri={option.imageUrl} style={StyleSheet.absoluteFill}/>
     <LinearGradient style={StyleSheet.absoluteFill} colors={['#08080e52','#08080e8c','#07070bed']}/>
    </Pressable>
    <View pointerEvents="box-none" style={b.row}><View pointerEvents="none" style={{flexShrink:1}}>{amount}</View><View style={b.tools}>{page.menu(option)}{choose}</View></View>
    <View pointerEvents="none" style={[b.row,{alignItems:'flex-start'}]}>
     <View style={b.text}><Text style={b.title}>{option.title}</Text><Text style={b.place}>{venue}</Text></View>
    </View>
    <View pointerEvents="box-none" style={[b.row,{flexDirection:'row-reverse'}]}>
     <View pointerEvents="none" style={b.support}>
      {voters.slice(0,3).map((v,i)=><View key={v.userId} style={{marginLeft:i?-7:0}}><MemberAvatar name={v.username} uri={v.avatarUrl} userId={v.userId} size={23}/></View>)}
      <Text style={[b.label,{marginLeft:5,flexShrink:1}]}>{count}</Text>
     </View>
     {vote}
    </View>
   </View>;
  })}
  {state.pending&&<ActivityIndicator color={colors.accent} accessibilityLabel={copy('common.loading')}/>}
  {!!error&&<Text accessibilityRole="alert" style={b.action}>{copy(error)}</Text>}
  {ballot.canDecide&&<Text style={b.note}>{copy('groups.ballotAfter')}</Text>}
 </View>;
}
const b=StyleSheet.create({
 page:{gap:12},
 row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},
 tile:{borderRadius:24,borderCurve:'continuous',overflow:'hidden',minHeight:196,padding:13,paddingBottom:8,justifyContent:'space-between',gap:12,backgroundColor:'#303036'},
 outline:{boxShadow:'inset 0 0 0 2px #ff0050'},
 text:{flex:1,minWidth:0,gap:3},title:{fontSize:24,fontWeight:'700',color:'white',letterSpacing:-.6},
 place:{fontSize:13,fontWeight:'500',color:'#f7f7fa'},price:{fontSize:12,paddingVertical:6,paddingHorizontal:9,fontWeight:'600',borderRadius:16,overflow:'hidden',backgroundColor:'#121217a8',color:'white'},
 tools:{flexDirection:'row',alignItems:'center',gap:4},support:{flexDirection:'row',alignItems:'center',flexShrink:1,minWidth:0},
 label:{fontSize:13,fontWeight:'600',color:'white'},hit:{justifyContent:'center',minHeight:44},
 vote:{minHeight:36,minWidth:90,alignItems:'center',justifyContent:'center',flexDirection:'row',paddingHorizontal:12,borderRadius:22,gap:4,backgroundColor:'#ffffff30'},
 selected:{backgroundColor:'#ff0050',borderColor:'#ff0050'},selectedSoft:{backgroundColor:'#a20b3b70'},
 pick:{height:44,width:44,justifyContent:'center',alignItems:'center'},radio:{width:28,height:28,borderRadius:14,backgroundColor:'#10101455',borderWidth:1.5,borderColor:'#ddd',alignItems:'center',justifyContent:'center'},
 action:{color:'#ff5882',fontSize:14,fontWeight:'600',textAlign:'center'},note:{textAlign:'center',color:'#b8b8c2',fontSize:13,padding:8},
});
