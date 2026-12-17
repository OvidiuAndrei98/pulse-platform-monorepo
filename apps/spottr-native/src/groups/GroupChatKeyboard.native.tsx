import React,{createContext,forwardRef,useContext,useLayoutEffect,useMemo,useState} from 'react';
import {Platform} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {
 KeyboardChatScrollView,KeyboardContext,KeyboardStickyView,useGenericKeyboardHandler,useKeyboardContext,
 useReanimatedKeyboardAnimation,type KeyboardChatScrollViewRef,type NativeEvent,
} from 'react-native-keyboard-controller';
import Animated,{useAnimatedReaction,useAnimatedStyle,useSharedValue,type SharedValue} from 'react-native-reanimated';
import type {RootParamList} from '../navigation/types';
import type {GroupChatScrollProps} from './GroupChatKeyboard';
import {composerKeyboardOffset,composerHorizontalInset} from './groupChatGeometry';

type ChatLayout = {height:SharedValue<number>; closing:SharedValue<boolean>};
const ChatKeyboard=createContext<ChatLayout|undefined>(undefined);
export function GroupChatKeyboardProvider({children,bottomInset}:{children:React.ReactNode;bottomInset:number}){
 const height=useSharedValue(54+bottomInset);
 const closing=useSharedValue(false);
 const layout=useMemo(()=>({height,closing}),[height,closing]);
 return <ChatKeyboard.Provider value={layout}>
  {Platform.OS==='ios'?<IosChatKeyboard closing={closing}>{children}</IosChatKeyboard>:children}
 </ChatKeyboard.Provider>;
}

type KeyboardFrame=Pick<NativeEvent,'height'|'progress'>;
function IosChatKeyboard({children,closing}:{children:React.ReactNode;closing:SharedValue<boolean>}){
 const keyboard=useKeyboardContext();
 const live=useSharedValue<KeyboardFrame>({height:0,progress:0});
 const beforeHide=useSharedValue<KeyboardFrame|null>(null);
 const height=useSharedValue(0);
 const progress=useSharedValue(0);

 // The iOS provider publishes the target on keyboardWillShow/Hide. Feed this
 // chat's StickyView and its horizontal padding the actual movement frames.
 const move=(event:NativeEvent)=>{
  'worklet';
  live.value={height:Math.max(0,event.height),progress:Math.max(0,Math.min(1,event.progress||0))};
 };
 useGenericKeyboardHandler({
  onStart:event=>{
   'worklet';
   // UIKit can announce a hide before navigation receives the pop gesture.
   beforeHide.value=!closing.value&&event.height===0?live.value:null;
  },
  onMove:move,
  onInteractive:move,
  onEnd:event=>{
   'worklet';
   move(event);
   beforeHide.value=null;
  },
 },[live,beforeHide,closing]);

 useAnimatedReaction(
  ()=>closing.value?null:live.value,
  frame=>{
   const visible=frame??beforeHide.value;
   if(!frame)beforeHide.value=null;
   if(!visible)return;
   height.value=-visible.height;
   progress.value=visible.progress;
  },
 );
 const scoped=useMemo(()=>({...keyboard,reanimated:{height,progress}}),[keyboard,height,progress]);
 return <KeyboardContext.Provider value={scoped}>{children}</KeyboardContext.Provider>;
}

// UIKit keeps the outgoing screen focused throughout an interactive pop.
// Freeze the keyboard on the UI thread and stop vertical drags on the list.
function useChatBackGesture(closing:SharedValue<boolean>|undefined){
 const navigation=useNavigation<NativeStackNavigationProp<RootParamList,'FriendGroup'>>();
 const [scrollLocked,setScrollLocked]=useState(false);
 useLayoutEffect(()=>{
  if(Platform.OS!=='ios'||!closing)return;
  const lock=(value:boolean)=>{
   closing.value=value;
   setScrollLocked(value);
  };
  const start=navigation.addListener('transitionStart',({data})=>lock(data.closing&&navigation.isFocused()));
  // A cancelled pop emits gestureCancel instead of another willAppear.
  const cancel=navigation.addListener('gestureCancel',()=>lock(false));
  const focus=navigation.addListener('focus',()=>lock(false));
  return ()=>{start();cancel();focus()};
 },[closing,navigation]);
 return scrollLocked;
}

export const GroupChatScrollView=forwardRef<KeyboardChatScrollViewRef,GroupChatScrollProps>(function GroupChatScrollView({bottomInset,onViewportInset,active=true,...props},ref){
 const layout=useContext(ChatKeyboard);
 const scrollLocked=useChatBackGesture(layout?.closing);
 return <KeyboardChatScrollView {...props} ref={ref} inverted directionalLockEnabled
  scrollEnabled={scrollLocked?false:props.scrollEnabled}
  freeze={!active||layout?.closing} keyboardLiftBehavior="whenAtEnd" extraContentPadding={layout?.height}
  offset={composerKeyboardOffset(bottomInset)} onContentInsetChange={insets=>{if(active&&!scrollLocked)onViewportInset?.(insets.top)}}
  automaticallyAdjustContentInsets={false} automaticallyAdjustKeyboardInsets={false} contentInsetAdjustmentBehavior="never"/>;
});
/** The complete row follows the same native keyboard progress, including drag. */
export function GroupComposerDock({children,bottomInset,active=true}:{children:React.ReactNode;bottomInset:number;active?:boolean;onDockHeight?:(height:number)=>void}){
 const height=useContext(ChatKeyboard)?.height;
 const {progress}=useReanimatedKeyboardAnimation();
 // Width changes with the native keyboard progress; text and icons never scale.
 const inset=useAnimatedStyle(()=>({paddingHorizontal:composerHorizontalInset(progress.value)}));
 return <KeyboardStickyView pointerEvents="box-none" style={{position:'absolute',bottom:0,left:0,right:0}} onLayout={event=>{if(height&&active&&event.nativeEvent.layout.height>0)height.value=event.nativeEvent.layout.height}} offset={{closed:0,opened:composerKeyboardOffset(bottomInset)}}><Animated.View pointerEvents="box-none" style={inset}>{children}</Animated.View></KeyboardStickyView>;
}
