import {useEffect,useMemo,useRef,useState} from 'react';
import {Platform,Pressable,StyleSheet,View,useWindowDimensions,type GestureResponderEvent,type PressableProps} from 'react-native';
import Animated,{Easing,useAnimatedStyle,useSharedValue,withTiming} from 'react-native-reanimated';
import {BlurView} from 'expo-blur';
import {LinearGradient} from 'expo-linear-gradient';
import {Check,ChevronRight} from 'lucide-react-native';
import {
  chooseProposal,confirmedSelection,createChatVotes,saveComparison,
  type Comparison,type Selection,
} from '@packages/app-core/social/groupComparison';
import {MemberAvatar} from '../outings/OutingPrimitives';
import {Text} from '../ui/Text';
import {EventImage} from '../ui/common';
import {useReducedMotionPreference} from '../ui/useReducedMotionPreference';
import {usePreferences} from '../usePreferences';
import {useChatMatte} from './useChatMatte';
import type {BallotProps} from './GroupBallot';

type Proposal = Comparison['options'][number];

export function ChatBallot({ballot,store,groupId,plan,actor,busy,onEvent,onOpen}:BallotProps) {
  const {copy}=usePreferences('copy');
  const {width,fontScale}=useWindowDimensions();
  const reduced=useReducedMotionPreference(), matte=useChatMatte();
  const [choosing,setChoosing]=useState(false);
  const [selection,setSelection]=useState<Selection>({});
  const confirming=useRef(false);
  const pending=useRef(new Set<string>());
  const [voting,setVoting]=useState<ReadonlySet<string>>(()=>new Set());
  const votes=useMemo(()=>createChatVotes(store,groupId,plan.id,actor),[store,groupId,plan.id,actor,ballot.round]);
  const picking=choosing&&ballot.canDecide;
  const selected=confirmedSelection(ballot,selection.choice);
  const error=selection.error??(selection.choice&&!selected?'groups.responseContextChanged':undefined);
  const blocked=!!selection.pending||(busy&&!voting.size);
  const small=width<=365;
  const maxDigits=Math.max(...ballot.options.map(row=>String(row.votes).length));
  const voterWidth=ballot.voterWidth+Math.ceil(Math.max(0,fontScale-1)*maxDigits*10);
  const toggle=async(key:string)=>{
    if(blocked||confirming.current||pending.current.has(key))return;
    if(picking){setSelection(chooseProposal(ballot,key));return}
    pending.current.add(key);
    setVoting(new Set(pending.current));
    setSelection({});
    const error=await votes.submit(ballot,key);
    pending.current.delete(key);
    setVoting(new Set(pending.current));
    if(error)setSelection({error});
  };
  const decide=async()=>{
    if(!picking||!selected||blocked||pending.current.size||confirming.current)return;
    confirming.current=true;
    setSelection({choice:selection.choice,pending:true});
    const error=await saveComparison(store,groupId,plan.id,actor,ballot,selected.key,'choose');
    confirming.current=false;
    setSelection({choice:selection.choice,error});
  };
  const heading=<>
    <Text style={[s.heading,small&&s.smallHeading]}>{ballot.heading}</Text>
    <Text style={[s.hint,small&&s.smallHint]}>{copy(picking?'groups.voteSelect':'groups.voteHint')}</Text>
  </>;
  return <View testID={'group-ballot-'+plan.id}>
    <View testID="group-vote-head" style={s.head}>
      {picking||!onOpen?<View style={s.date}>{heading}</View>:
       <Tap style={s.date} testID="group-reference-compare" accessibilityLabel={[copy('groups.viewOuting'),ballot.heading,copy('groups.voteHint')].join(', ')} onPress={onOpen}>
        {heading}
       </Tap>}
      {ballot.canDecide&&<Tap testID={picking?'group-cancel-choice':'group-start-choice'}
        disabled={blocked||!!voting.size} style={s.decide} onPress={()=>{
          if(pending.current.size||confirming.current)return;
          setChoosing(!picking);setSelection({});
        }}>
        <Text style={[s.action,small&&s.smallAction]}>{copy(picking?'groups.voteCancel':'groups.voteDecide')}</Text>
        {!picking&&<ChevronRight size={15} strokeWidth={1.85} color="#ff537c"/>}
      </Tap>}
    </View>
    <View style={s.list}>
      {ballot.options.map((row,index)=><Panorama key={row.key} row={row}
        checked={picking?selected?.key===row.key:row.supported} picking={picking}
        disabled={blocked||(!picking&&!row.canVote)} submitting={voting.has(row.key)}
        evening={index%2===1} narrow={width<=360} voterWidth={voterWidth}
        matte={matte} reduced={reduced} onEvent={onEvent} onToggle={()=>void toggle(row.key)}/>)}
    </View>
    {!!error&&<Text accessibilityRole="alert" style={s.error}>{copy(error)}</Text>}
    {picking&&<Tap testID="group-confirm-choice" style={[s.confirm,(!selected||blocked)&&s.inactive]}
      disabled={!selected||blocked} onPress={()=>void decide()}>
      <Text style={s.confirmText}>{selected?copy('groups.pickEvent',{event:selected.option.title}):copy('groups.ballotSelect')}</Text>
    </Tap>}
  </View>;
}

// A drag that stays within a large poster can still produce a platform press.
// Reject it without claiming the responder or interfering with list scrolling.
function Tap({onPress,style,disabled,children,...props}:PressableProps) {
  const start=useRef<{x:number;y:number}|null>(null),dragged=useRef(false);
  const move=({nativeEvent:e}:Pick<GestureResponderEvent,'nativeEvent'>)=>{
    const origin=start.current;
    if(origin&&e&&Math.hypot(e.pageX-origin.x,e.pageY-origin.y)>9)dragged.current=true;
  };
  const [focused,setFocused]=useState(false);
  return <Pressable accessibilityRole="button" disabled={disabled} {...props}
    onPointerDown={Platform.OS==='web'?({nativeEvent:e})=>{dragged.current=false;start.current={x:e.pageX,y:e.pageY}}:undefined}
    onPointerCancel={()=>{dragged.current=true}}
    onPressIn={({nativeEvent:e})=>{
      if(Platform.OS==='web'&&start.current&&Number.isFinite(e.pageX))return;
      dragged.current=false;start.current={x:e.pageX,y:e.pageY};
    }}
    onPressMove={move} onTouchCancel={()=>{dragged.current=true}}
    onPress={event=>{move(event);if(!dragged.current&&!disabled)onPress?.(event);start.current=null}}
    onFocus={e=>setFocused(Platform.OS==='web'&&!!(e.currentTarget as unknown as HTMLElement).matches?.(':focus-visible'))}
    onBlur={()=>setFocused(false)}
    style={state=>[typeof style==='function'?style(state):style,focused&&s.focus]}>
    {children}
  </Pressable>;
}

type PanoramaProps={
  row:Proposal;checked:boolean;picking:boolean;disabled:boolean;submitting:boolean;evening:boolean;narrow:boolean;
  voterWidth:number;reduced:boolean;matte:boolean;onEvent:(id:string)=>void;onToggle:()=>void;
};
function Panorama({row,checked,picking,disabled,submitting,evening,narrow,voterWidth,reduced,matte,onEvent,onToggle}:PanoramaProps) {
  const {copy}=usePreferences('copy');
  const {option,votes,voters,slot,meta,ratio,count,proposer}=row;
  const id=option.eventId;
  const label=[option.title,slot,meta,proposer&&copy('groups.ballotProposed',{name:proposer.username,event:option.title})].filter(Boolean).join(', ');
  const action=picking?copy('groups.pickEvent',{event:option.title}):[copy(checked?'groups.voteRemove':'groups.voteSupport'),option.title].join(' · ');
  const size=narrow?26:29;
  // Disabling a web button blurs it. While saving, keep its keyboard focus
  // and let the same guard as the circle block any additional activation.
  const rowDisabled=disabled||(submitting&&Platform.OS!=='web');
  const progress=useSharedValue(ratio??0),light=useSharedValue(1);
  const previous=useRef(ratio),lastTap=useRef(-Infinity);
  useEffect(()=>{
    if(reduced||ratio==null||previous.current==null)progress.value=ratio??0;
    else if(previous.current!==ratio)progress.value=withTiming(ratio,{duration:270,easing:Easing.bezier(.2,.8,.2,1)});
    previous.current=ratio;
    if(reduced)light.value=1;
  },[progress,light,ratio,reduced]);
  const fill=useAnimatedStyle(()=>({width:(progress.value*100+'%') as `${number}%`}));
  const pulse=useAnimatedStyle(()=>({opacity:(1-light.value)*.345,transform:[{scale:1+18*light.value/size}]}));
  const vote=()=>{
    if(disabled||submitting||Date.now()-lastTap.current<260)return;
    lastTap.current=Date.now();
    if(!reduced){light.value=0;light.value=withTiming(1,{duration:350,easing:Easing.out(Easing.cubic)})}
    onToggle();
  };
  const circle={width:size,height:size,borderRadius:size/2};
  return <View testID={'group-proposal-'+id} style={s.tile}>
    <Poster uri={option.imageUrl} evening={evening}/>
    <View style={s.about}>
      <Tap testID={'group-option-open-'+id} style={[s.copy,narrow&&s.narrowCopy]}
        accessibilityLabel={label} disabled={picking&&disabled}
        accessible={!picking} tabIndex={picking?-1:0} aria-hidden={picking}
        onPress={picking?vote:()=>onEvent(id)}>
        <Text style={s.title}>{option.title}</Text>
        {!!slot&&<Text style={s.slot}>{slot}</Text>}
        {!!meta&&<Text style={s.meta}>{meta}</Text>}
      </Tap>
      {/* The right strip extends the same voting action above the track.
          Both rectangles are inside the poster. Only the row is announced. */}
      <Tap accessible={false} aria-hidden focusable={false} tabIndex={-1}
        importantForAccessibility="no-hide-descendants" disabled={disabled||submitting} onPress={vote} style={s.strip}>
        <View testID={'group-vote-circle-'+id} style={circle}>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,circle,s.light,pulse]}/>
          <View style={[circle,s.circle,checked?s.on:matte?s.matte:s.off]}>
            {!checked&&!matte&&Platform.OS==='ios'&&<BlurView intensity={12} tint="dark" style={StyleSheet.absoluteFill}/>}
            {checked&&<Check size={19} strokeWidth={2.6} color="#fff"/>}
          </View>
        </View>
      </Tap>
    </View>
    <Tap testID={picking?'group-choose-'+id:'group-preference-'+id+'-toggle'}
      accessibilityRole={picking&&Platform.OS!=='web'?'radio':'button'} disabled={rowDisabled}
      accessibilityState={picking&&Platform.OS!=='web'?{checked,disabled}:{selected:checked,disabled:rowDisabled,busy:submitting}}
      aria-busy={submitting}
      aria-pressed={Platform.OS==='web'?checked:undefined}
      accessibilityLabel={[action,slot,count].filter(Boolean).join(', ')}
      onPress={vote} style={[s.row,narrow&&s.narrowRow]}>
      <View testID={'group-vote-track-'+id} style={s.bar}>
        <Animated.View testID={'group-vote-fill-'+id} style={[s.fill,checked&&s.supported,fill]}/>
      </View>
      <View testID={'group-vote-voters-'+id} style={[s.ticks,{width:voterWidth}]}>
        {voters.length>0&&row.voterLimit>0&&<View style={s.faces}>
          {voters.slice(0,row.voterLimit).map((person,i)=><View key={person.userId} style={s.face}>
            <MemberAvatar name={person.username} uri={person.avatarUrl} userId={person.userId} size={21}
              initialBackground={i%2?'#254d61':'#503340'}/>
          </View>)}
        </View>}
        <Text style={s.count}>{votes}</Text>
      </View>
    </Tap>
  </View>;
}

function Poster({uri,evening}:{uri?:string;evening:boolean}) {
  const [aspect,setAspect]=useState(356/154);
  // CSS diagonal endpoints extend past the tile when its aspect changes.
  const radians=(evening?38:40)*Math.PI/180;
  const sin=Math.sin(radians),cos=Math.cos(radians),length=aspect*sin+cos;
  const dx=sin*length/aspect/2,dy=cos*length/2;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({nativeEvent:{layout}})=>{
    if(layout.width>0&&layout.height>0)setAspect(layout.width/layout.height);
  }}>
    <EventImage style={StyleSheet.absoluteFill} uri={uri} fadeIn={false} fallback="neutral"/>
    <LinearGradient style={StyleSheet.absoluteFill} colors={[evening?'#060509ca':'#060509bc','#06050900']}
      start={{x:.5-dx,y:.5+dy}} end={{x:.5+dx,y:.5-dy}} locations={[0,evening?.74:.71]}/>
    <LinearGradient style={StyleSheet.absoluteFill} start={{x:0,y:1}} end={{x:0,y:0}}
      colors={evening?['#121115fd','#111015d7','#0a090e45','#0a090e00']:['#121115fc','#111015ce','#0a090e4d','#0a090e00']}
      locations={[0,.25,evening?.66:.6,.99]}/>
  </View>;
}

const shadow={textShadowColor:'#00000077',textShadowRadius:7,textShadowOffset:{width:0,height:1}};
const s=StyleSheet.create({
  head:{flexDirection:'row',alignItems:'center',marginHorizontal:2,minHeight:44,marginBottom:15,gap:10},
  date:{flex:1,minHeight:44,justifyContent:'center',gap:3},
  heading:{fontSize:20,fontWeight:'700',letterSpacing:-.7,lineHeight:24,color:'#fafafa'},
  smallHeading:{fontSize:17,lineHeight:21},
  hint:{fontSize:13,lineHeight:16,letterSpacing:-.15,color:'#a6a6af'},
  smallHint:{fontSize:12,lineHeight:15},
  decide:{minHeight:44,minWidth:44,maxWidth:'45%',flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:1},
  action:{fontSize:14,fontWeight:'600',letterSpacing:-.3,color:'#ff537c',flexShrink:1},
  smallAction:{fontSize:12},
  list:{gap:10},
  tile:{borderRadius:22,overflow:'hidden',backgroundColor:'#151518'},
  about:{flexDirection:'row'},
  copy:{flex:1,minHeight:110,justifyContent:'flex-end',paddingTop:16,paddingLeft:15,paddingRight:8,paddingBottom:1,gap:2},
  narrowCopy:{minHeight:100,paddingLeft:13},
  title:{...shadow,color:'#fafafa',fontSize:23,fontWeight:'700',lineHeight:25.76,letterSpacing:-.9,marginBottom:2},
  slot:{...shadow,color:'white',fontSize:13,fontWeight:'600',lineHeight:16,letterSpacing:-.24,fontVariant:['tabular-nums']},
  meta:{...shadow,color:'#e3e1e4',fontSize:12,fontWeight:'500',letterSpacing:-.15,lineHeight:16.2},
  strip:{width:62,alignItems:'flex-end',justifyContent:'flex-end',paddingRight:15,paddingBottom:16},
  circle:{alignItems:'center',justifyContent:'center',overflow:'hidden'},
  on:{backgroundColor:'#ff004a',boxShadow:'inset 0 1px 1px #ffffff38,0 2px 6px #81002a2b'},
  off:{backgroundColor:'#ffffff15',borderWidth:1.5,borderColor:'#ffffff99',...Platform.select({web:{backdropFilter:'blur(12px)'}})},
  matte:{backgroundColor:'#303036',borderWidth:1.5,borderColor:'#ffffff99'},
  light:{backgroundColor:'white'},
  row:{flexDirection:'row',alignItems:'center',minHeight:44,paddingHorizontal:15,gap:10},
  narrowRow:{paddingHorizontal:13},
  bar:{flex:1,height:5,borderRadius:5,overflow:'hidden',backgroundColor:'#ffffff35'},
  fill:{height:'100%',borderRadius:5,backgroundColor:'#e2dee7'},
  supported:{backgroundColor:'#ff1c5d'},
  ticks:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:7},
  faces:{flexDirection:'row',paddingLeft:6},
  face:{marginLeft:-6,borderRadius:11,boxShadow:'0 0 0 1.6px #151519'},
  count:{fontSize:14,fontWeight:'600',letterSpacing:-.3,color:'#fafafa'},
  focus:{outlineStyle:'solid',outlineColor:'white',outlineWidth:2,outlineOffset:-2},
  confirm:{marginTop:9,minHeight:46,justifyContent:'center',alignItems:'center',paddingHorizontal:16,paddingVertical:8,borderRadius:28,backgroundColor:'#ff0049'},
  confirmText:{fontSize:14,fontWeight:'600',letterSpacing:-.3,color:'white',textAlign:'center'},
  inactive:{opacity:.4},
  error:{marginTop:8,fontSize:14,lineHeight:19,color:'#ff537c'},
});
